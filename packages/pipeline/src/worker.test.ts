// The queue and the worker after a crash, against the proov_test database: a job whose worker
// stopped is tried again while it has attempts left and then ends failed; the scan it carried
// ends failed with the reason and is never charged; a scan whose run throws on its last attempt
// never stays "running".

import { createServer } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { periodStart } from '@proov/core';
import { abandonStale, claim, createDb, enqueue, MAX_ATTEMPTS, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { TEST_DB_URL } from './test-db.js';
import { startWorker } from './worker.js';

const db = createDb(TEST_DB_URL);
const longAgo = () => new Date(Date.now() - 10 * 60_000);

describe('queue', () => {
  it('re-takes a job whose worker stopped while it has attempts left, then leaves it failed', async () => {
    const type = `test-${Date.now()}-${Math.random()}`;
    const id = await enqueue(db, type, { n: 1 });
    expect((await claim(db, type))?.attempts).toBe(1);
    // Its worker stopped: the lock goes stale.
    await db.update(schema.jobs).set({ lockedAt: longAgo() }).where(eq(schema.jobs.id, id));
    expect((await claim(db, type))?.attempts).toBe(MAX_ATTEMPTS);
    await db.update(schema.jobs).set({ lockedAt: longAgo() }).where(eq(schema.jobs.id, id));
    expect(await claim(db, type)).toBeNull();
    expect((await abandonStale(db, type)).map((j) => j.id)).toEqual([id]);
    const [row] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, id));
    expect([row!.status, row!.lastError]).toEqual(['failed', `its worker stopped ${MAX_ATTEMPTS} time(s) while running it`]);
    expect(await abandonStale(db, type)).toEqual([]);
  });
});

describe('worker after a crash', () => {
  it('ends a scan its worker kept stopping, and a scan whose last run throws, failed and not charged', async () => {
    // Only this test's scans in the queue (files run one at a time).
    await db.delete(schema.jobs).where(eq(schema.jobs.type, 'scan'));
    const [org] = await db.insert(schema.organizations).values({ name: 'Crash test', plan: 'free' }).returning({ id: schema.organizations.id });
    const [project] = await db
      .insert(schema.projects)
      .values({ orgId: org!.id, name: 'crash.test', origin: `https://crash-${Date.now()}.test`, baseUrls: [], allowedHosts: [] })
      .returning({ id: schema.projects.id });
    const scanOf = async () => (await db.insert(schema.scans).values({ projectId: project!.id, type: 'audit', status: 'running', target: 'https://crash.test/' }).returning({ id: schema.scans.id }))[0]!.id;
    await db.insert(schema.orgUsage).values({ orgId: org!.id, periodStart: periodStart(new Date()), scans: 2 });

    // 1. Its worker stopped on every run: nothing is left to try.
    const stopped = await scanOf();
    await db.insert(schema.jobs).values({ type: 'scan', payload: { scanId: stopped }, status: 'running', attempts: MAX_ATTEMPTS, lockedAt: longAgo() });
    // 2. Its last run throws (the organization's plan is unknown to this version).
    const throws = await scanOf();
    const jobId = await enqueue(db, 'scan', { scanId: throws });
    await db.update(schema.jobs).set({ attempts: MAX_ATTEMPTS - 1 }).where(eq(schema.jobs.id, jobId));
    await db.update(schema.organizations).set({ plan: 'retired-plan' }).where(eq(schema.organizations.id, org!.id));

    const logs: string[] = [];
    const worker = startWorker({
      db,
      storage: createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-worker-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } }),
      trustTargets: true,
      userAgent: 'test',
      defaults: { maxPages: 1, maxFullPages: 1 },
      pollMs: 50,
      log: (m) => logs.push(m),
    });
    const settled = async () => {
      for (let i = 0; i < 200; i++) {
        const rows = await db.select({ status: schema.scans.status }).from(schema.scans).where(sql`${schema.scans.id} in (${stopped}, ${throws})`);
        if (rows.every((r) => r.status === 'failed')) return;
        await new Promise((r) => setTimeout(r, 50));
      }
    };
    await settled();
    await worker.stop();

    const rows = await db.select({ id: schema.scans.id, status: schema.scans.status, error: schema.scans.error, counted: schema.scans.counted }).from(schema.scans).where(eq(schema.scans.projectId, project!.id));
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(stopped)).toMatchObject({ status: 'failed', counted: false, error: expect.stringContaining(`The scanner stopped ${MAX_ATTEMPTS} times while running this scan`) });
    expect(byId.get(throws)).toMatchObject({ status: 'failed', counted: false, error: expect.stringContaining('The scan could not finish: unknown plan "retired-plan"') });
    const [usage] = await db.select({ scans: schema.orgUsage.scans }).from(schema.orgUsage).where(eq(schema.orgUsage.orgId, org!.id));
    expect(usage!.scans).toBe(0);
    expect(logs.some((l) => l.includes(`crashed (run ${MAX_ATTEMPTS} of ${MAX_ATTEMPTS})`))).toBe(true);
  });
});

describe('worker time limit', () => {
  it('stops a scan that runs past its limit: failed with the reason, not retried, the worker carries on', async () => {
    // A site that takes the connection and never answers.
    const sockets = new Set<Socket>();
    const silent = createServer(() => {});
    silent.on('connection', (c) => sockets.add(c));
    await new Promise<void>((r) => silent.listen(0, '127.0.0.1', r));
    const origin = `http://127.0.0.1:${(silent.address() as AddressInfo).port}`;
    await db.delete(schema.jobs).where(eq(schema.jobs.type, 'scan'));
    const [org] = await db.insert(schema.organizations).values({ name: 'Slow test', plan: 'internal' }).returning({ id: schema.organizations.id });
    const [project] = await db
      .insert(schema.projects)
      .values({ orgId: org!.id, name: 'slow.test', origin, baseUrls: [], allowedHosts: [] })
      .returning({ id: schema.projects.id });
    const [scan] = await db.insert(schema.scans).values({ projectId: project!.id, type: 'audit', status: 'queued', target: `${origin}/` }).returning({ id: schema.scans.id });
    const jobId = await enqueue(db, 'scan', { scanId: scan!.id });
    let stuck = 0;
    const logs: string[] = [];
    const worker = startWorker({
      db,
      storage: createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-worker-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } }),
      trustTargets: true,
      userAgent: 'test',
      defaults: { maxPages: 1, maxFullPages: 1 },
      pollMs: 50,
      scanMaxMs: 1,
      onStuck: () => stuck++,
      log: (m) => logs.push(m),
    });
    const statusOf = async () => (await db.select({ status: schema.scans.status }).from(schema.scans).where(eq(schema.scans.id, scan!.id)))[0]?.status;
    const jobStatusOf = async () => (await db.select({ status: schema.jobs.status }).from(schema.jobs).where(eq(schema.jobs.id, jobId)))[0]?.status;
    // The worker ends the scan first and its job a moment later: both are waited for.
    for (let i = 0; i < 400 && ((await statusOf()) !== 'failed' || (await jobStatusOf()) !== 'failed'); i++) await new Promise((r) => setTimeout(r, 50));
    const [row] = await db.select({ status: schema.scans.status, error: schema.scans.error }).from(schema.scans).where(eq(schema.scans.id, scan!.id));
    expect(row).toMatchObject({ status: 'failed', error: expect.stringContaining('The scan ran longer than') });
    const [job] = await db.select({ status: schema.jobs.status }).from(schema.jobs).where(eq(schema.jobs.id, jobId));
    expect(job!.status).toBe('failed');
    // The site answers at last (its connections close): the stopped scan lets go, nothing is stuck.
    for (const c of sockets) c.destroy();
    silent.close();
    await worker.stop();
    expect(stuck).toBe(0);
  }, 120_000);
});

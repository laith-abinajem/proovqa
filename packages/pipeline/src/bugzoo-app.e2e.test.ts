// End to end: the app bug zoo (bugzoo/p4-app, a small clinic app) — one planted bug per class
// learned from public bug trackers (docs/research/public-issues). A real scan must catch each on
// its own page, report no clean look-alike, and the planted bugs no check catches yet stay listed
// in expected.json ("notYetCaught"): together they are the measured catch rate. Needs Postgres
// (proov_test) and Chromium.

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createScan } from './project.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';
import { serveZoo, zooDir } from './zoo-server.js';

const expected = JSON.parse(readFileSync(join(zooDir('p4-app'), 'expected.json'), 'utf8')) as {
  plantedBugs: { id: string; where: string; ruleId: string }[];
  notYetCaught: { id: string; where: string }[];
  cleanTraps: { id: string; forbid: { ruleId?: string; text?: string } }[];
};

const db = createDb(TEST_DB_URL);
let zoo: Awaited<ReturnType<typeof serveZoo>>;

beforeAll(async () => {
  zoo = await serveZoo('p4-app');
  await freshSite(db, zoo.base);
}, 60_000);

afterAll(async () => {
  await zoo.close();
});

describe('app bug zoo (end to end)', () => {
  it('catches every planted bug on its own page and reports no clean look-alike', async () => {
    const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-zoo-app-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
    const limits = { maxPages: 10, maxFullPages: 10 };
    const scanId = await createScan(db, `${zoo.base}/`, { ...limits, envType: 'test' });
    const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: limits });
    expect(out.error).toBeUndefined();
    expect(out.status).toBe('done');

    const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
    const bugs = findings.filter((f) => f.type !== 'needs-review');
    const pathOf = (url: string | null) => (url ? new URL(url).pathname : '');
    const missed = expected.plantedBugs.filter((b) => !bugs.some((f) => f.ruleId === b.ruleId && pathOf(f.url) === b.where)).map((b) => `${b.id} (${b.ruleId} on ${b.where})`);
    expect(missed, 'planted bugs Proov missed').toEqual([]);

    const hitTraps = expected.cleanTraps.filter((t) =>
      findings.some((f) => (!t.forbid.ruleId || f.ruleId === t.forbid.ruleId) && (!t.forbid.text || `${f.title} ${f.actual} ${f.url}`.includes(t.forbid.text))),
    );
    expect(hitTraps.map((t) => t.id), 'clean look-alikes reported (false positives)').toEqual([]);

    // The measured rate: planted classes caught, of every planted class (caught + not yet).
    const all = expected.plantedBugs.length + expected.notYetCaught.length;
    expect(`${expected.plantedBugs.length - missed.length} of ${all}`).toBe(`${expected.plantedBugs.length} of ${all}`);
  }, 400_000);
});

// Database-backed tests (monitors, alerts, share links) against the proov_test database
// (see test-db.ts; created and migrated by test-db.setup.ts). They fail, never skip, without Postgres.

import { createDb, schema } from '@proov/db';
import { eq, ne } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { notifyFinishedMonitorScans, runDueMonitors, summarizeChange, type AlertSender } from './monitor.js';
import { getOrCreateProject } from './project.js';
import { createShareLink, listShareLinks, resolveShareLink, revokeShareLink } from './share.js';
import { TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);

const uniqueTarget = () => `https://t${Date.now()}${Math.floor(Math.random() * 1e6)}.example.com/`;

describe('share links', () => {
  it('resolves a live link, counts views, refuses wrong, revoked and expired tokens', async () => {
    const p = await getOrCreateProject(db, uniqueTarget());
    const [scan] = await db.insert(schema.scans).values({ projectId: p.projectId, type: 'audit', status: 'done' }).returning();
    const secret = 'test-secret-'.padEnd(40, 'x');
    const link = await createShareLink(db, scan!.id, { mode: 'owner', lang: 'ar', days: 7, secret });

    expect(await resolveShareLink(db, link.token, secret)).toEqual({ scanId: scan!.id, mode: 'owner', lang: 'ar' });
    expect(await resolveShareLink(db, link.token, 'another-secret'.padEnd(40, 'y'))).toBeNull();
    expect(await resolveShareLink(db, link.token.slice(0, -2) + 'AA', secret)).toBeNull();
    expect(await resolveShareLink(db, '<script>', secret)).toBeNull();

    const [listed] = await listShareLinks(db, scan!.id);
    expect(listed!.views).toBe(1);
    // the raw token is never stored
    const [row] = await db.select().from(schema.shareLinks).where(eq(schema.shareLinks.id, link.id));
    expect(row!.tokenHash).not.toContain(link.token);

    expect(await revokeShareLink(db, link.id)).toBe(true);
    expect(await resolveShareLink(db, link.token, secret)).toBeNull();

    const old = await createShareLink(db, scan!.id, { mode: 'developer', lang: 'en', days: 1, secret });
    await db.update(schema.shareLinks).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.shareLinks.id, old.id));
    expect(await resolveShareLink(db, old.token, secret)).toBeNull();
  });
});

describe('monitors', () => {
  it('queues a due monitor once and alerts once, only when something changed', async () => {
    const target = uniqueTarget();
    const p = await getOrCreateProject(db, target);
    const [m] = await db
      .insert(schema.monitors)
      .values({ projectId: p.projectId, target, intervalHours: 24, notifyEmail: 'owner@shop.example.com', slackWebhook: 'https://hooks.slack.com/services/T/B/X', teamsWebhook: 'https://prod-1.westeurope.logic.azure.com/workflows/w/triggers/manual/paths/invoke' })
      .returning();
    // The test database outlives runs: monitors left by earlier runs fall due a day later, and
    // claiming them all made this test slow (and could push this monitor out of the batch).
    await db.update(schema.monitors).set({ enabled: false }).where(ne(schema.monitors.id, m!.id));

    const first = await runDueMonitors({ db, publicBaseUrl: 'http://localhost:3001' });
    const [mon] = await db.select().from(schema.monitors).where(eq(schema.monitors.id, m!.id));
    const scanId = mon!.lastScanId!;
    expect(first).toEqual([scanId]);
    expect(mon!.nextRunAt.getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
    // not due any more → not queued again
    expect(await runDueMonitors({ db, publicBaseUrl: 'http://localhost:3001' })).not.toContain(scanId);

    const sent: string[] = [];
    const alerts: AlertSender = {
      email: async (msg) => void sent.push(`email:${msg.to}:${msg.subject}`),
      slack: async (_url, text) => void sent.push(`slack:${text.split('\n')[0]}`),
      teams: async (_url, title) => void sent.push(`teams:${title}`),
    };
    // still queued → nothing to send
    expect(await notifyFinishedMonitorScans({ db, alerts, publicBaseUrl: 'http://x' })).toBe(0);

    await db.update(schema.scans).set({ status: 'done', verdict: 'not-ready', coverage: { fixed: [] } }).where(eq(schema.scans.id, scanId));
    await db.insert(schema.findings).values({
      scanId,
      fingerprint: 'fp-1',
      type: 'bug',
      title: 'Checkout button does nothing',
      url: target,
      category: 'functional',
      severity: 'S2',
      confidence: 'high',
      oracle: 'purpose',
      owner: 'site',
      env: {},
      steps: [],
      expected: 'x',
      actual: 'y',
      fixHint: 'z',
      historyStatus: 'new',
    });
    expect(await notifyFinishedMonitorScans({ db, alerts, publicBaseUrl: 'http://x' })).toBe(3);
    expect(sent[0]).toContain('email:owner@shop.example.com:Proov: 1 new issue(s) (worst S2)');
    expect(sent[2]).toBe(sent[0]!.replace(/^email:owner@shop\.example\.com:/, 'teams:'));
    // each finished scan alerts once
    expect(await notifyFinishedMonitorScans({ db, alerts, publicBaseUrl: 'http://x' })).toBe(0);
  });
});

describe('summarizeChange', () => {
  const base = { target: 'shop.sa', status: 'done', verdict: 'ready', previousVerdict: 'ready', newBugs: [], regressed: [], fixedCount: 2, error: null, link: 'L' };
  it('is quiet when nothing changed', () => {
    expect(summarizeChange(base).changed).toBe(false);
  });
  it('alerts on a verdict change and on a failed run', () => {
    expect(summarizeChange({ ...base, verdict: 'not-ready' }).subject).toContain('now Not ready');
    expect(summarizeChange({ ...base, status: 'failed', error: 'DNS' }).changed).toBe(true);
  });
});

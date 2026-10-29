import { vaultKeyFrom } from '@proov/auth-kit';
import { createDb, schema } from '@proov/db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { removeTracker, saveTracker, sendFindingIssue, sendOpenBugs, trackerFor, type PublishIssue } from './issues.js';
import { getOrCreateProject } from './project.js';
import { buildReportData } from './report-data.js';
import { TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const vk = vaultKeyFrom('unit-vault-key-0123456789abcdef0123');

async function scanWith(projectId: string, findings: { fp: string; title: string; category?: 'functional' | 'security'; status?: 'open' | 'accepted-risk' }[]) {
  const [scan] = await db.insert(schema.scans).values({ projectId, type: 'audit', status: 'done', target: 'https://shop.test/' }).returning({ id: schema.scans.id });
  const rows = await db
    .insert(schema.findings)
    .values(
      findings.map((f) => ({
        scanId: scan!.id,
        fingerprint: f.fp,
        ruleId: 'ui-dead-click',
        type: 'bug' as const,
        title: f.title,
        url: 'https://shop.test/cart',
        category: f.category ?? ('functional' as const),
        severity: 'S2' as const,
        confidence: 'high' as const,
        oracle: 'purpose' as const,
        env: {},
        steps: ['Open https://shop.test/cart'],
        expected: 'x',
        actual: 'Nothing happens',
        reproductions: 2,
        fixHint: 'Wire the click handler.',
        customerStatus: f.status ?? ('open' as const),
      })),
    )
    .returning({ id: schema.findings.id });
  return { scanId: scan!.id, ids: rows.map((r) => r.id) };
}

describe('sending findings to an issue tracker', () => {
  it('creates an issue once per problem, and later scans link to the same issue', async () => {
    const { projectId } = await getOrCreateProject(db, `https://issues-${Math.random().toString(36).slice(2)}.test/`);
    const published: { config: unknown; title: string; body: string; labels: string[] }[] = [];
    const publish: PublishIssue = async (config, issue) => {
      published.push({ config, ...issue });
      return { key: `#${published.length}`, url: `https://github.com/acme/shop/issues/${published.length}` };
    };
    const first = await scanWith(projectId, [{ fp: 'fp-checkout', title: 'Checkout button does nothing' }]);
    await expect(sendFindingIssue(db, vk, first.ids[0]!, publish, { hideSecurity: false })).rejects.toThrow(/connect an issue tracker/);

    await saveTracker(db, vk, projectId, 'github', 'GitHub · acme/shop', { kind: 'github', token: 'github_pat_secret_value_123', repo: 'acme/shop' });
    expect(await trackerFor(db, projectId)).toEqual({ kind: 'github', label: 'GitHub · acme/shop' });
    const [stored] = await db.select().from(schema.issueTrackers).where(eq(schema.issueTrackers.projectId, projectId));
    expect(JSON.stringify(stored)).not.toContain('github_pat_secret_value_123');

    const sent = await sendFindingIssue(db, vk, first.ids[0]!, publish, { hideSecurity: false, reportUrl: (s, f) => `http://proov.local/#/scan/${s}/findings?f=${f}` });
    expect(sent).toEqual({ tracker: 'github', key: '#1', url: 'https://github.com/acme/shop/issues/1', existing: false });
    expect(published[0]).toMatchObject({ config: { kind: 'github', token: 'github_pat_secret_value_123', repo: 'acme/shop' }, title: 'Checkout button does nothing', labels: ['proov', 'S2', 'functional'] });
    expect(published[0]!.body).toContain('### Steps to reproduce');
    expect(published[0]!.body).toContain(`[Open this finding in Proov](http://proov.local/#/scan/${first.scanId}/findings?f=${first.ids[0]})`);

    // Sent again, or found again in a later scan: the same issue, nothing new created.
    expect(await sendFindingIssue(db, vk, first.ids[0]!, publish, { hideSecurity: false })).toMatchObject({ key: '#1', existing: true });
    const later = await scanWith(projectId, [{ fp: 'fp-checkout', title: 'Checkout button does nothing' }]);
    expect(await sendFindingIssue(db, vk, later.ids[0]!, publish, { hideSecurity: false })).toMatchObject({ key: '#1', existing: true });
    expect(published).toHaveLength(1);
    expect((await buildReportData(db, later.scanId, { assetSrc: (k) => k, hideSecurity: false }))!.findings[0]!.issue).toEqual({ tracker: 'github', key: '#1', url: 'https://github.com/acme/shop/issues/1' });

    await removeTracker(db, projectId);
    expect(await trackerFor(db, projectId)).toBeNull();
  });

  it('never sends a security finding the requester may not see', async () => {
    const { projectId } = await getOrCreateProject(db, `https://issues-${Math.random().toString(36).slice(2)}.test/`);
    await saveTracker(db, vk, projectId, 'github', 'GitHub · acme/shop', { kind: 'github', token: 't', repo: 'acme/shop' });
    const s = await scanWith(projectId, [{ fp: 'fp-sec', title: 'Missing security header', category: 'security' }]);
    const publish: PublishIssue = async () => ({ key: '#9', url: 'u' });
    await expect(sendFindingIssue(db, vk, s.ids[0]!, publish, { hideSecurity: true })).rejects.toThrow(/verify the site/);
  });

  it('sends every open bug once, skips accepted risks, and stops when the tracker refuses', async () => {
    const { projectId } = await getOrCreateProject(db, `https://issues-${Math.random().toString(36).slice(2)}.test/`);
    await saveTracker(db, vk, projectId, 'jira', 'Jira · WEB', { kind: 'jira' });
    const s = await scanWith(projectId, [
      { fp: 'a', title: 'Bug A' },
      { fp: 'b', title: 'Bug B' },
      { fp: 'c', title: 'Accepted', status: 'accepted-risk' },
    ]);
    let n = 0;
    const ok: PublishIssue = async () => ({ key: `WEB-${++n}`, url: `https://acme.atlassian.net/browse/WEB-${n}` });
    const r = await sendOpenBugs(db, vk, s.scanId, ok, { hideSecurity: false });
    expect(r.sent.map((x) => x.key).sort()).toEqual(['WEB-1', 'WEB-2']);
    expect(await sendOpenBugs(db, vk, s.scanId, ok, { hideSecurity: false })).toEqual({ sent: [], alreadySent: 2 });

    const s2 = await scanWith(projectId, [{ fp: 'd', title: 'Bug D' }, { fp: 'e', title: 'Bug E' }]);
    let calls = 0;
    const refused: PublishIssue = async () => {
      calls++;
      throw new Error('Jira refused the token — check it has not expired');
    };
    expect(await sendOpenBugs(db, vk, s2.scanId, refused, { hideSecurity: false })).toEqual({ sent: [], alreadySent: 0, error: 'Jira refused the token — check it has not expired' });
    expect(calls).toBe(1);
  });
});

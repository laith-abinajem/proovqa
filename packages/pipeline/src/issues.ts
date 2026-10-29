// Send findings to the site's issue tracker (GitHub Issues, Jira, Linear). The tracker clients
// live in @proov/trackers and are passed in by the app (`publish`); this module keeps the setting
// sealed, builds the issue from the report (so hidden security details stay hidden), and records
// what was sent — by fingerprint, so a problem found again later links to its existing issue.

import { seal, unseal, type VaultKey } from '@proov/auth-kit';
import { schema, type Db } from '@proov/db';
import { and, eq } from 'drizzle-orm';
import { markdownIssue } from './exports.js';
import { buildReportData } from './report-data.js';

/** Creates one issue in the tracker described by `config`; throws with a plain message. */
export type PublishIssue = (config: unknown, issue: { title: string; body: string; labels: string[] }) => Promise<{ key: string; url: string }>;

export interface SentIssue {
  tracker: string;
  key: string;
  url: string;
  /** True when the issue already existed (sent before), so nothing new was created. */
  existing: boolean;
}

export async function saveTracker(db: Db, vk: VaultKey, projectId: string, kind: string, label: string, config: unknown): Promise<void> {
  const sealed = seal(JSON.stringify(config), vk, projectId);
  await db
    .insert(schema.issueTrackers)
    .values({ projectId, kind, label, config: sealed })
    .onConflictDoUpdate({ target: schema.issueTrackers.projectId, set: { kind, label, config: sealed, updatedAt: new Date() } });
}

export async function removeTracker(db: Db, projectId: string): Promise<void> {
  await db.delete(schema.issueTrackers).where(eq(schema.issueTrackers.projectId, projectId));
}

/** What is connected (no secrets), or null. */
export async function trackerFor(db: Db, projectId: string): Promise<{ kind: string; label: string } | null> {
  const [t] = await db.select({ kind: schema.issueTrackers.kind, label: schema.issueTrackers.label }).from(schema.issueTrackers).where(eq(schema.issueTrackers.projectId, projectId));
  return t ?? null;
}

/** Send one finding. `hideSecurity` must match what the requester may see (unverified sites). */
export async function sendFindingIssue(
  db: Db,
  vk: VaultKey,
  findingId: string,
  publish: PublishIssue,
  opts: { hideSecurity: boolean; reportUrl?: (scanId: string, findingId: string) => string },
): Promise<SentIssue> {
  const [row] = await db
    .select({ scanId: schema.findings.scanId, fingerprint: schema.findings.fingerprint, projectId: schema.scans.projectId })
    .from(schema.findings)
    .innerJoin(schema.scans, eq(schema.scans.id, schema.findings.scanId))
    .where(eq(schema.findings.id, findingId));
  if (!row) throw new Error('finding not found');
  const [tracker] = await db.select().from(schema.issueTrackers).where(eq(schema.issueTrackers.projectId, row.projectId));
  if (!tracker) throw new Error('connect an issue tracker for this site first (Sites → Issue tracker)');

  const [already] = await db
    .select()
    .from(schema.sentIssues)
    .where(and(eq(schema.sentIssues.projectId, row.projectId), eq(schema.sentIssues.fingerprint, row.fingerprint), eq(schema.sentIssues.tracker, tracker.kind)));
  if (already) return { tracker: already.tracker, key: already.key, url: already.url, existing: true };

  const data = await buildReportData(db, row.scanId, { assetSrc: (k) => k, hideSecurity: opts.hideSecurity });
  const f = data?.findings.find((x) => x.id === findingId);
  if (!data || !f) throw new Error('this finding is not visible — verify the site to see and send security details');

  const link = opts.reportUrl ? `\n[Open this finding in Proov](${opts.reportUrl(row.scanId, findingId)})\n` : '';
  const created = await publish(JSON.parse(unseal(tracker.config, vk, row.projectId)), {
    title: f.title,
    body: markdownIssue(f, data.target) + link,
    labels: ['proov', f.severity, f.category],
  });
  await db
    .insert(schema.sentIssues)
    .values({ projectId: row.projectId, fingerprint: row.fingerprint, tracker: tracker.kind, key: created.key, url: created.url })
    .onConflictDoNothing();
  return { tracker: tracker.kind, ...created, existing: false };
}

/** Send every open verified bug of a scan that has no issue yet. Stops at the first error that
 *  would repeat for every bug (a refused token, a missing project). */
export async function sendOpenBugs(
  db: Db,
  vk: VaultKey,
  scanId: string,
  publish: PublishIssue,
  opts: { hideSecurity: boolean; reportUrl?: (scanId: string, findingId: string) => string; max?: number },
): Promise<{ sent: SentIssue[]; alreadySent: number; error?: string }> {
  const data = await buildReportData(db, scanId, { assetSrc: (k) => k, hideSecurity: opts.hideSecurity });
  const open = (data?.findings ?? []).filter((f) => (f.type ?? 'bug') === 'bug' && (f.customerStatus ?? 'open') === 'open' && f.id);
  const out: { sent: SentIssue[]; alreadySent: number; error?: string } = { sent: [], alreadySent: 0 };
  for (const f of open.slice(0, opts.max ?? 50)) {
    try {
      const r = await sendFindingIssue(db, vk, f.id!, publish, opts);
      if (r.existing) out.alreadySent++;
      else out.sent.push(r);
    } catch (e) {
      out.error = (e as Error).message;
      break;
    }
  }
  return out;
}

// Send findings to the site's issue tracker (GitHub Issues, Jira, Linear). The tracker clients
// live in @proov/trackers and are passed in by the app (`publish`); this module keeps the setting
// sealed, builds the issue from the report (so hidden security details stay hidden), and records
// what was sent — by fingerprint and target (the repository or project), so a problem found
// again later links to its issue there, and a closed issue whose problem is still there reopens.

import { seal, unseal, type VaultKey } from '@proov/auth-kit';
import { schema, type Db } from '@proov/db';
import { and, eq } from 'drizzle-orm';
import { markdownIssue, noRefs } from './exports.js';
import { buildReportData } from './report-data.js';

/** Creates one issue in the tracker described by `config`; throws with a plain message. */
export type PublishIssue = (config: unknown, issue: { title: string; body: string; labels: string[] }) => Promise<{ key: string; url: string }>;

/** The problem of an issue that already exists was found again: reopen or comment on it when the
 *  team had closed it (trackers' issueFoundAgain); 'open' when it was still open. */
export type FoundAgainIssue = (config: unknown, key: string, comment: string) => Promise<'open' | 'reopened' | 'commented'>;

export interface SentIssue {
  tracker: string;
  key: string;
  url: string;
  /** True when the issue already existed (sent before), so nothing new was created. */
  existing: boolean;
  /** For an existing issue the team had closed: reopened (GitHub) or commented (Jira, Linear). */
  followUp?: 'reopened' | 'commented';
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
  opts: { hideSecurity: boolean; reportUrl?: (scanId: string, findingId: string) => string; foundAgain?: FoundAgainIssue },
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
    .where(and(eq(schema.sentIssues.projectId, row.projectId), eq(schema.sentIssues.fingerprint, row.fingerprint), eq(schema.sentIssues.target, tracker.label)));
  const link = (scanId: string) => (opts.reportUrl ? `[Open this finding in Proov](${opts.reportUrl(scanId, findingId)})` : '');
  if (already) {
    const sent = { tracker: already.tracker, key: already.key, url: already.url, existing: true };
    if (!opts.foundAgain) return sent;
    const [scan] = await db.select({ createdAt: schema.scans.createdAt }).from(schema.scans).where(eq(schema.scans.id, row.scanId));
    const when = (scan?.createdAt ?? new Date()).toISOString().slice(0, 10);
    const state = await opts.foundAgain(JSON.parse(unseal(tracker.config, vk, row.projectId)), already.key, `Proov found this again in the scan of ${when}, so it is not fixed yet. ${link(row.scanId)}`.trim());
    return state === 'open' ? sent : { ...sent, followUp: state };
  }

  const data = await buildReportData(db, row.scanId, { assetSrc: (k) => k, hideSecurity: opts.hideSecurity });
  const f = data?.findings.find((x) => x.id === findingId);
  if (!data || !f) throw new Error('this finding is not visible — verify the site to see and send security details');

  const created = await publish(JSON.parse(unseal(tracker.config, vk, row.projectId)), {
    title: noRefs(f.title),
    body: markdownIssue(f, data.target) + (opts.reportUrl ? `\n${link(row.scanId)}\n` : ''),
    labels: ['proov', f.severity, f.category, ...(f.type && f.type !== 'bug' ? [f.type] : [])],
  });
  await db
    .insert(schema.sentIssues)
    .values({ projectId: row.projectId, fingerprint: row.fingerprint, tracker: tracker.kind, target: tracker.label, key: created.key, url: created.url })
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
  opts: { hideSecurity: boolean; reportUrl?: (scanId: string, findingId: string) => string; foundAgain?: FoundAgainIssue; max?: number },
): Promise<{ sent: SentIssue[]; alreadySent: number; reopened: SentIssue[]; error?: string }> {
  const data = await buildReportData(db, scanId, { assetSrc: (k) => k, hideSecurity: opts.hideSecurity });
  const open = (data?.findings ?? []).filter((f) => (f.type ?? 'bug') === 'bug' && (f.customerStatus ?? 'open') === 'open' && f.id);
  const out: { sent: SentIssue[]; alreadySent: number; reopened: SentIssue[]; error?: string } = { sent: [], alreadySent: 0, reopened: [] };
  for (const f of open.slice(0, opts.max ?? 50)) {
    try {
      const r = await sendFindingIssue(db, vk, f.id!, publish, opts);
      if (r.followUp) out.reopened.push(r);
      else if (r.existing) out.alreadySent++;
      else out.sent.push(r);
    } catch (e) {
      out.error = (e as Error).message;
      break;
    }
  }
  return out;
}

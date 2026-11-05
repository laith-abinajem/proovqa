// A site's "test a ticket when it is ready" setting, and the change test a tracker's webhook starts:
// only a hash of the webhook's secret is kept, and one ticket is never tested twice at once.

import { schema, type Db } from '@proov/db';
import { and, eq, gt, inArray, or, sql } from 'drizzle-orm';
import type { ScanOptions } from './project.js';

export interface TicketTriggerSetting {
  enabled: boolean;
  /** Jira and Linear: the status that means "ready to test". */
  status: string | null;
  /** Any tracker: the label that means "ready to test". */
  label: string | null;
  /** The address the ticket is tested on (a staging site, or the site itself). */
  testUrl: string;
  envType: 'production' | 'test';
  /** Post the result on the ticket when the test ends. */
  commentBack: boolean;
  /** Also test each pull request when it opens and when it gets new commits (GitHub). */
  pullRequests: boolean;
}

/** A finished test of the same ticket this recent is the same request again (a tracker that sends twice). */
export const RETEST_AFTER_MS = 10 * 60_000;

const setting = (r: typeof schema.ticketTriggers.$inferSelect): TicketTriggerSetting => ({
  enabled: r.enabled,
  status: r.status,
  label: r.label,
  testUrl: r.testUrl,
  envType: r.envType === 'test' ? 'test' : 'production',
  commentBack: r.commentBack,
  pullRequests: r.pullRequests,
});

export async function ticketTriggerFor(db: Db, projectId: string): Promise<TicketTriggerSetting | null> {
  const [r] = await db.select().from(schema.ticketTriggers).where(eq(schema.ticketTriggers.projectId, projectId));
  return r ? setting(r) : null;
}

/** For a webhook call: the setting, the hash of its secret, and the site's organization. */
export async function ticketTriggerForHook(db: Db, projectId: string): Promise<(TicketTriggerSetting & { secretHash: string; orgId: string }) | null> {
  const [r] = await db
    .select({ t: schema.ticketTriggers, orgId: schema.projects.orgId })
    .from(schema.ticketTriggers)
    .innerJoin(schema.projects, eq(schema.projects.id, schema.ticketTriggers.projectId))
    .where(eq(schema.ticketTriggers.projectId, projectId));
  return r ? { ...setting(r.t), secretHash: r.t.secretHash, orgId: r.orgId } : null;
}

/** Saves the setting; `secretHash` is required the first time and replaces the secret when given. */
export async function saveTicketTrigger(db: Db, projectId: string, s: TicketTriggerSetting, secretHash?: string): Promise<void> {
  if (secretHash) {
    const values = { ...s, secretHash, updatedAt: new Date() };
    await db.insert(schema.ticketTriggers).values({ projectId, ...values }).onConflictDoUpdate({ target: schema.ticketTriggers.projectId, set: values });
    return;
  }
  const done = await db.update(schema.ticketTriggers).set({ ...s, updatedAt: new Date() }).where(eq(schema.ticketTriggers.projectId, projectId)).returning({ id: schema.ticketTriggers.projectId });
  if (done.length === 0) throw new Error('a new setting needs its webhook secret');
}

export async function removeTicketTrigger(db: Db, projectId: string): Promise<void> {
  await db.delete(schema.ticketTriggers).where(eq(schema.ticketTriggers.projectId, projectId));
}

/** Whether this ticket of this site's tracker is waiting, running, or was tested in the last minutes;
 *  only the organization's own scans are looked at. `commit`: a pull request's commit, which is tested once. */
export async function ticketTestUnderway(db: Db, orgId: string, trackerProjectId: string, key: string, now = new Date(), o: { commit?: boolean } = {}): Promise<boolean> {
  const change = sql`${schema.scans.options} -> 'change'`;
  const rows = await db
    .select({ id: schema.scans.id })
    .from(schema.scans)
    .where(
      and(
        inArray(schema.scans.projectId, db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.orgId, orgId))),
        sql`${change} ->> 'trackerProjectId' = ${trackerProjectId}`,
        sql`${change} -> 'refTexts' @> ${JSON.stringify([key])}::jsonb`,
        o.commit ? undefined : or(inArray(schema.scans.status, ['queued', 'running']), gt(schema.scans.createdAt, new Date(now.getTime() - RETEST_AFTER_MS))),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** The scan a ticket that reached "ready to test" starts: a change test of that ticket, read from the
 *  site's tracker, with the result posted back on it when the team asked for that. A pull request's
 *  newest commit is kept too: new commits are a new test, a repeated event is not. */
export function ticketTestOptions(s: TicketTriggerSetting, trackerProjectId: string, key: string, sha?: string): ScanOptions {
  return {
    change: { refTexts: [key, ...(sha ? [sha] : [])], trackerProjectId, ...(s.commentBack ? { reportTo: key } : {}) },
    ...(s.envType === 'test' ? { envType: 'test' as const } : {}),
  };
}

// Projects are reused across scans by origin, so history (new / fixed / regressed) works.

import { resolve } from 'node:path';
import { schema, type Db } from '@proov/db';
import { and, desc, eq, isNotNull } from 'drizzle-orm';
import type { ChangeContext } from './change.js';

export interface ScanOptions {
  /** Test a change: what it is (summary, ticket, diff); the scan plans and runs checks for it. */
  change?: ChangeContext;
  /** Ask the person who started the scan, on its page, what only they know after the first round of journeys, and
   *  walk the journeys it helps again with the answers. Set only for a scan a person started from the dashboard. */
  ask?: boolean;
  /** Walk the site's main journeys with the AI (the money tour, a logged-in app's main area). On by
   *  default except for a change test and a one-page scan; false turns it off. */
  journeys?: boolean;
  maxPages?: number;
  /** Test the given address and nothing else: one page as a visitor, and with each test login
   *  that same address (not the page the site opens after logging in). */
  onlyPage?: boolean;
  maxFullPages?: number;
  browser?: boolean;
  /** Quick browser pass (screenshots, console/network, overflow) for pages that don't get the
   *  full pass. Default true; false = HTML-only checks for those pages (faster). */
  lightBrowser?: boolean;
  exercise?: boolean;
  envType?: 'production' | 'test';
  /** Also test the pages behind the site's saved test logins (default true when any exist). */
  logins?: boolean;
  /** Only these saved logins (by role); default all. */
  roles?: string[];
  /** Also check the key pages in these engines: Safari's (WebKit, as an iPhone) and Firefox. */
  engines?: ('webkit' | 'firefox')[];
  /** Test the forms (default true). */
  forms?: boolean;
  /** Re-check key pages in dark mode, with reduced motion and as a phone on 4G (default true). */
  conditions?: boolean;
  /** Let correct form entries reach the server (creates records, marked as Proov tests). */
  submitForms?: boolean;
  /** Many users at once: this many sessions per account (and for visitors), capped by the
   *  environment's limits. Verified owners only. */
  concurrency?: { sessions: number };
  /** Several users writing at once: each sendable form sent by several sessions at the same
   *  moment, and twice by a double click. Verified owners, staging / test scans, with submitForms. */
  writeTogether?: boolean;
  /** Check that login and password-reset forms limit repeated attempts (made-up accounts only).
   *  Verified owners; the owner's tick is their authorization. */
  rateLimits?: boolean;
}

export function originOf(target: string): { origin: string; name: string; isFile: boolean } {
  if (/^https?:\/\//i.test(target)) {
    const u = new URL(target);
    return { origin: u.origin.toLowerCase(), name: u.hostname.replace(/^www\./, ''), isFile: false };
  }
  const abs = resolve(target);
  return { origin: 'file://' + abs, name: abs.split('/').slice(-2).join('/'), isFile: true };
}

async function workspaceOrg(db: Db): Promise<string> {
  // Found by its plan, which only an operator sets — never by a name a customer could also type.
  const [org] = await db.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.plan, 'internal')).orderBy(schema.organizations.createdAt).limit(1);
  if (org) return org.id;
  // Proov's own workspace (local tools, tests): never sold, so no plan limits.
  const [created] = await db.insert(schema.organizations).values({ name: 'Local workspace', plan: 'internal' }).returning({ id: schema.organizations.id });
  return created!.id;
}

/** The organization's site for this address (created on first use). Without an organization:
 *  the local workspace (command-line runs, tests). Two organizations testing the same site each
 *  have their own. */
export async function getOrCreateProject(db: Db, target: string, org?: string): Promise<{ projectId: string; environmentId: string; origin: string; isFile: boolean }> {
  const { origin, name, isFile } = originOf(target);
  const orgId = org ?? (await workspaceOrg(db));
  // Insert-if-missing, then read: two first scans of a new site at once (parallel CI jobs) share
  // one site and one environment (unique indexes in packages/db/src/schema.ts).
  await db
    .insert(schema.projects)
    .values({ orgId, name, origin, baseUrls: [target], allowedHosts: isFile ? [] : [new URL(origin).hostname] })
    .onConflictDoNothing({ target: [schema.projects.orgId, schema.projects.origin] });
  const [project] = await db
    .select()
    .from(schema.projects)
    .where(and(eq(schema.projects.orgId, orgId), eq(schema.projects.origin, origin)))
    .limit(1);
  let [env] = await db.select().from(schema.environments).where(eq(schema.environments.projectId, project!.id)).orderBy(schema.environments.createdAt).limit(1);
  if (!env) {
    await db
      .insert(schema.environments)
      .values({ projectId: project!.id, type: 'production', baseUrl: isFile ? origin : target })
      .onConflictDoNothing({ target: [schema.environments.projectId, schema.environments.type] });
    [env] = await db.select().from(schema.environments).where(eq(schema.environments.projectId, project!.id)).orderBy(schema.environments.createdAt).limit(1);
  }
  return { projectId: project!.id, environmentId: env!.id, origin, isFile };
}

/** Create a queued scan record (the API returns its id immediately; a worker runs it). */
export async function createScan(db: Db, target: string, options: ScanOptions = {}, from: { monitorId?: string; type?: 'audit' | 'monitor' | 'ci'; orgId?: string } = {}): Promise<string> {
  const p = await getOrCreateProject(db, target, from.orgId);
  const [scan] = await db
    .insert(schema.scans)
    .values({
      projectId: p.projectId,
      environmentId: p.environmentId,
      type: from.type ?? (from.monitorId ? 'monitor' : 'audit'),
      monitorId: from.monitorId ?? null,
      status: 'queued',
      target,
      options: options as Record<string, unknown>,
      progress: { stage: 'queued', percent: 0, message: 'Waiting for a worker…' },
    })
    .returning({ id: schema.scans.id });
  return scan!.id;
}

/** The project's verification that was last checked, of those that ever succeeded; undefined when it was never verified. */
export async function latestVerification(db: Db, projectId: string): Promise<typeof schema.domainVerifications.$inferSelect | undefined> {
  const [v] = await db
    .select()
    .from(schema.domainVerifications)
    .where(and(eq(schema.domainVerifications.projectId, projectId), isNotNull(schema.domainVerifications.verifiedAt)))
    .orderBy(desc(schema.domainVerifications.lastCheckedAt))
    .limit(1);
  return v;
}

/** Is the project's host owner-verified (recently)? */
export async function isVerified(db: Db, projectId: string, maxAgeMs = 7 * 24 * 3600_000): Promise<boolean> {
  const v = await latestVerification(db, projectId);
  if (!v?.verifiedAt) return false;
  const checked = (v.lastCheckedAt ?? v.verifiedAt).getTime();
  return v.lastResult !== false && Date.now() - checked < maxAgeMs;
}

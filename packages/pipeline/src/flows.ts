// Recorded flows of a site (packages/replay): saved, replayed in every scan, and the site context
// they — and every other owner-driven browser (recorder, cleanup) — run in: the site's access
// headers, the private-address policy, and a logged-in session of a saved test account.

import type { VaultKey } from '@proov/auth-kit';
import type { BrowserSession, ContextOptions, SessionState } from '@proov/browser';
import { schema, type Db } from '@proov/db';
import type { Flow, ReplayResult } from '@proov/replay';
import { isPrivateOrReservedHost } from '@proov/safety';
import { desc, eq } from 'drizzle-orm';
import { loginsForScan, openCredentials, type TestInbox } from './logins.js';
import { RoleSession } from './role-session.js';
import { siteHeaders } from './site-access.js';

export interface SiteContext {
  /** For new browser contexts: private-address policy and the site's access headers. */
  ctxOpts: Pick<ContextOptions, 'allowPrivate' | 'siteHeaders'>;
  /** The access headers themselves, for requests made outside a page. */
  headers: Record<string, string>;
}

/** The context every browser for this site runs in. Local addresses only with dev trust. */
export async function siteContext(db: Db, projectId: string, target: string, o: { vaultKey?: VaultKey | undefined; trustTargets?: boolean | undefined }): Promise<SiteContext> {
  let host = '';
  try {
    host = new URL(target).hostname;
  } catch {
    // a file target: no host, no headers
  }
  const allowPrivate = !!o.trustTargets && (host === 'localhost' || isPrivateOrReservedHost(host));
  const headers = o.vaultKey ? await siteHeaders(db, o.vaultKey, projectId) : {};
  return { ctxOpts: { allowPrivate, ...(Object.keys(headers).length ? { siteHeaders: { site: target, headers } } : {}) }, headers };
}

/** A fresh login as the site's saved test account `role`; null when there is none or it fails. */
export async function signedInState(
  db: Db,
  projectId: string,
  role: string,
  session: BrowserSession,
  o: { vaultKey?: VaultKey | undefined; inbox?: TestInbox | undefined; ctxOpts: SiteContext['ctxOpts'] },
): Promise<SessionState | null> {
  if (!o.vaultKey) return null;
  const [row] = await loginsForScan(db, projectId, [role]);
  if (!row) return null;
  const run = new RoleSession(row.id, role, openCredentials(row, o.vaultKey, o.inbox), o.ctxOpts);
  return (await run.login(session)).ok ? run.state : null;
}

export interface FlowRow extends Flow {
  id: string;
  projectId: string;
  lastResult: FlowRunSummary | null;
  createdAt: string;
}

/** What is kept of a replay (no screenshot bytes). */
export interface FlowRunSummary {
  outcome: ReplayResult['outcome'];
  at?: number;
  message?: string;
  steps: { step: string; ok: boolean; note?: string }[];
  ranAt: string;
}

const toRow = (r: typeof schema.flows.$inferSelect): FlowRow => ({
  id: r.id,
  projectId: r.projectId,
  name: r.name,
  ...(r.role ? { role: r.role } : {}),
  startUrl: r.startUrl,
  steps: r.steps as Flow['steps'],
  lastResult: (r.lastResult as FlowRunSummary | null) ?? null,
  createdAt: r.createdAt.toISOString(),
});

export async function listFlows(db: Db, projectId: string): Promise<FlowRow[]> {
  return (await db.select().from(schema.flows).where(eq(schema.flows.projectId, projectId)).orderBy(desc(schema.flows.createdAt))).map(toRow);
}

export async function getFlow(db: Db, id: string): Promise<FlowRow | null> {
  const [r] = await db.select().from(schema.flows).where(eq(schema.flows.id, id));
  return r ? toRow(r) : null;
}

export async function saveFlow(db: Db, projectId: string, flow: Flow): Promise<FlowRow> {
  const [r] = await db
    .insert(schema.flows)
    .values({ projectId, name: flow.name.slice(0, 120), role: flow.role ?? null, startUrl: flow.startUrl, steps: flow.steps })
    .returning();
  return toRow(r!);
}

export async function deleteFlow(db: Db, id: string): Promise<boolean> {
  return (await db.delete(schema.flows).where(eq(schema.flows.id, id)).returning({ id: schema.flows.id })).length > 0;
}

export function runSummary(r: ReplayResult): FlowRunSummary {
  return {
    outcome: r.outcome,
    ...(r.at !== undefined ? { at: r.at } : {}),
    ...(r.message ? { message: r.message } : {}),
    steps: r.steps.map((s) => ({ step: s.step, ok: s.ok, ...(s.note ? { note: s.note } : {}) })),
    ranAt: new Date().toISOString(),
  };
}

export async function recordFlowRun(db: Db, id: string, r: ReplayResult): Promise<FlowRunSummary> {
  const summary = runSummary(r);
  await db.update(schema.flows).set({ lastResult: summary as unknown as Record<string, unknown> }).where(eq(schema.flows.id, id));
  return summary;
}

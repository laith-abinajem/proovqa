// Shared state and helpers for the API route modules.

import { localFileRefusal } from '@proov/safety';
import type { VaultKey } from '@proov/auth-kit';
import type { Config } from '@proov/config';
import type { TestInbox } from '@proov/pipeline';
import { schema, type Db } from '@proov/db';
import { buildReportData, isVerified } from '@proov/pipeline';
import type { ReportData } from '@proov/report';
import type { Storage } from '@proov/storage';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { readCookie, SESSION_COOKIE, sha256 } from './auth.js';

export interface ApiContext {
  cfg: Config;
  /** The signed-in organization's database handle for the request being served: every query is
   *  held to that organization by Postgres row-level security (packages/db orgScoped). Used outside
   *  a signed-in request it fails, instead of reading every organization's rows. */
  db: Db;
  /** The owner's handle, which row-level security does not apply to: sign-in, the public share
   *  page and badge, and work that spans organizations. Every use is meant to be read in review. */
  systemDb: Db;
  storage: Storage;
  /** Opens and seals site-login passwords (from VAULT_KEY). */
  vaultKey: VaultKey;
  /** Test inbox for logins whose sign-in codes or links come by email; absent = off. */
  inbox?: TestInbox;
  /** How often a password appears in known data breaches (auth.ts breachCount); absent = not asked. */
  breaches?: (password: string) => Promise<number | null>;
  /** The addresses a host name leads to (DNS); absent = the system resolver. Tests give their own. */
  resolveHost?: (host: string) => Promise<string[]>;
}

export type Role = 'owner' | 'admin' | 'member' | 'viewer';

/** Who is calling: the organization everything is read and written in, the role there, and
 *  the signed-in person (absent for an API key). */
export interface Member {
  orgId: string;
  role: Role;
  userId?: string;
  via: 'session' | 'key';
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by the sign-in check in app.ts on every route that needs one. */
    member?: Member;
  }
}

/** The member behind the request's session cookie, or null (none, unknown or expired). */
export async function sessionMember(ctx: ApiContext, req: FastifyRequest): Promise<Member | null> {
  const token = readCookie(req.headers.cookie, SESSION_COOKIE);
  if (!token) return null;
  const [row] = await ctx.systemDb
    .select({ id: schema.sessions.id, userId: schema.sessions.userId, orgId: schema.sessions.orgId, expiresAt: schema.sessions.expiresAt, lastSeenAt: schema.sessions.lastSeenAt, role: schema.memberships.role })
    .from(schema.sessions)
    .innerJoin(schema.memberships, and(eq(schema.memberships.userId, schema.sessions.userId), eq(schema.memberships.orgId, schema.sessions.orgId)))
    .where(eq(schema.sessions.tokenHash, sha256(token)));
  if (!row || row.expiresAt < new Date()) return null;
  if (Date.now() - row.lastSeenAt.getTime() > 3_600_000) await ctx.systemDb.update(schema.sessions).set({ lastSeenAt: new Date() }).where(eq(schema.sessions.id, row.id));
  return { orgId: row.orgId, role: row.role, userId: row.userId, via: 'session' };
}

/** The member behind an `Authorization: Bearer proov_…` key, or null (none, unknown or revoked).
 *  A key acts as a member of its organization: it can scan and read, not manage keys or people. */
export async function keyMember(ctx: ApiContext, req: FastifyRequest): Promise<Member | null> {
  const key = /^Bearer (proov_[\w-]{20,})$/.exec(req.headers.authorization ?? '')?.[1];
  if (!key) return null;
  const [row] = await ctx.systemDb
    .select({ id: schema.apiKeys.id, orgId: schema.apiKeys.orgId, revokedAt: schema.apiKeys.revokedAt, lastUsedAt: schema.apiKeys.lastUsedAt })
    .from(schema.apiKeys)
    .where(eq(schema.apiKeys.keyHash, sha256(key)));
  if (!row || row.revokedAt) return null;
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) await ctx.systemDb.update(schema.apiKeys).set({ lastUsedAt: new Date() }).where(eq(schema.apiKeys.id, row.id));
  return { orgId: row.orgId, role: 'member', via: 'key' };
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export const artifactPath = (key: string) => `/artifacts/${key}`;

type ScanRow = typeof schema.scans.$inferSelect;

/** Security details stay hidden for websites whose owner has not verified the domain. */
export async function hideSecurityFor(ctx: ApiContext, scan: Pick<ScanRow, 'projectId' | 'target'>): Promise<boolean> {
  if (ctx.cfg.LOCAL_DEV_TRUST_TARGETS) return false;
  if (!/^https?:/.test(scan.target ?? '')) return false; // local files are your own
  return !(await isVerified(ctx.db, scan.projectId));
}

/** The caller, set by the sign-in check in app.ts; a route without it is a bug, not a visitor. */
export function memberOf(req: FastifyRequest): Member {
  if (!req.member) throw new Error(`${req.method} ${req.url} has no sign-in check`);
  return req.member;
}

type ProjectRow = typeof schema.projects.$inferSelect;

/** A website of the caller's organization, or null once the reply is sent: 400 for a bad id, 404 for one unknown,
 *  another organization's or not a website. */
export async function orgSite(ctx: ApiContext, req: FastifyRequest, id: string, reply: FastifyReply): Promise<ProjectRow | null> {
  if (!isUuid(id)) {
    void reply.code(400).send({ error: 'bad id' });
    return null;
  }
  const p = await orgProject(ctx, req, id);
  if (!p?.origin || !/^https?:/.test(p.origin)) {
    void reply.code(404).send({ error: 'site not found' });
    return null;
  }
  return p;
}

/** What a person (or an API key) of the organization did, for its audit log. */
export function auditUser(ctx: ApiContext, req: FastifyRequest, action: string, target: string, meta?: Record<string, unknown>) {
  return ctx.db.insert(schema.auditLog).values({ orgId: memberOf(req).orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action, target, ...(meta ? { meta } : {}) });
}

/** A site of the caller's organization, or null — unknown or another organization's, which a
 *  route answers alike (404), so ids of other customers cannot even be confirmed. */
export async function orgProject(ctx: ApiContext, req: FastifyRequest, id: string): Promise<ProjectRow | null> {
  if (!isUuid(id)) return null;
  const [p] = await ctx.db
    .select()
    .from(schema.projects)
    .where(and(eq(schema.projects.id, id), eq(schema.projects.orgId, memberOf(req).orgId)));
  return p ?? null;
}

/** A scan of one of the caller's organization's sites, or null (see orgProject). */
export async function orgScan(ctx: ApiContext, req: FastifyRequest, id: string): Promise<ScanRow | null> {
  if (!isUuid(id)) return null;
  const [row] = await ctx.db
    .select({ scan: schema.scans })
    .from(schema.scans)
    .innerJoin(schema.projects, eq(schema.projects.id, schema.scans.projectId))
    .where(and(eq(schema.scans.id, id), eq(schema.projects.orgId, memberOf(req).orgId)));
  return row?.scan ?? null;
}

/** A finding of one of the caller's organization's scans, with its scan, or null. */
export async function orgFinding(ctx: ApiContext, req: FastifyRequest, id: string): Promise<{ finding: typeof schema.findings.$inferSelect; scan: ScanRow } | null> {
  if (!isUuid(id)) return null;
  const [row] = await ctx.db
    .select({ finding: schema.findings, scan: schema.scans })
    .from(schema.findings)
    .innerJoin(schema.scans, eq(schema.scans.id, schema.findings.scanId))
    .innerJoin(schema.projects, eq(schema.projects.id, schema.scans.projectId))
    .where(and(eq(schema.findings.id, id), eq(schema.projects.orgId, memberOf(req).orgId)));
  return row ?? null;
}

/** Image src as a data URI — for self-contained files (evidence zip, shared reports). */
export function embeddedAssetSrc(ctx: ApiContext) {
  return async (key: string) => {
    const o = await ctx.storage.get(key);
    return o ? `data:${o.contentType};base64,${o.body.toString('base64')}` : '';
  };
}

/** Report data for a finished scan with the right visibility rules applied. */
export async function reportDataFor(
  ctx: ApiContext,
  scan: ScanRow,
  opts: { assetSrc?: (key: string) => string | Promise<string>; forceHideSecurity?: boolean } = {},
): Promise<ReportData | null> {
  const hide = opts.forceHideSecurity || (await hideSecurityFor(ctx, scan));
  return buildReportData(ctx.db, scan.id, { assetSrc: opts.assetSrc ?? artifactPath, hideSecurity: hide });
}

/** Validate a scan/monitor target typed by a user: an http(s) URL, or, where `localFiles` (local development only),
 *  a web page file on the machine that runs the scan. */
export function cleanTarget(raw: unknown, o: { localFiles?: boolean } = {}): { target: string } | { error: string } {
  const target = String(raw ?? '').trim();
  if (!target) return { error: 'target is required' };
  if (target.length > 2000) return { error: 'target too long' };
  if (/^https?:\/\//i.test(target)) return { target };
  const refused = localFileRefusal(target, o.localFiles === true);
  return refused ? { error: refused } : { target };
}

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Runs `work` alone among the changes to one organization's team and limits: a transaction that
 *  holds an advisory lock on the organization, so two requests at once cannot both pass a count
 *  ("another owner is left", "a monitor is left") and both write. */
export function orgLocked<T>(db: Db, orgId: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${orgId}, 0))`);
    return work(tx);
  });
}

/** Someone who no longer manages this organization's team (removed, left, or below admin) keeps
 *  nothing they made there: their API keys stop working and their open invitations are cancelled. */
export async function revokeWhatTheyMade(tx: Tx, orgId: string, userId: string): Promise<void> {
  const now = new Date();
  await tx.update(schema.apiKeys).set({ revokedAt: now }).where(and(eq(schema.apiKeys.orgId, orgId), eq(schema.apiKeys.createdBy, userId), isNull(schema.apiKeys.revokedAt)));
  await tx
    .update(schema.invites)
    .set({ cancelledAt: now })
    .where(and(eq(schema.invites.orgId, orgId), eq(schema.invites.invitedBy, userId), isNull(schema.invites.acceptedAt), isNull(schema.invites.cancelledAt)));
}

export const NEEDS_OWNER = 'the team needs an owner — make someone else owner first';

/** Owners of the organization, counted inside orgLocked so the last one is always kept. */
export async function ownersOf(tx: Tx, orgId: string): Promise<number> {
  const [o] = await tx.select({ n: count() }).from(schema.memberships).where(and(eq(schema.memberships.orgId, orgId), eq(schema.memberships.role, 'owner')));
  return o?.n ?? 0;
}

/** Work in the API process that opens a browser of its own (testing a saved login, deleting test
 *  records): a few at a time, so a burst of requests cannot exhaust the process's memory. */
export const BROWSER_JOBS = 2;
export const BROWSER_BUSY = 'Proov is busy with other browser work right now — try again in a minute';
let browserJobs = 0;

/** A place for one browser job, released by the function it returns; null when all are taken. */
export function takeBrowserSlot(): (() => void) | null {
  if (browserJobs >= BROWSER_JOBS) return null;
  browserJobs++;
  let released = false;
  return () => {
    if (!released) browserJobs--;
    released = true;
  };
}

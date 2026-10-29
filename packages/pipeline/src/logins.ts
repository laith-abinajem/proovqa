// Site logins — the test accounts a customer gives us, one per role ("customer", "admin").
// Stored sealed (envelope encryption, @proov/auth-kit vault); the password is opened only here,
// inside the worker, at the moment the login form is filled. Nothing in this module returns,
// logs or stores it in readable form.

import { performLogin, seal, unseal, type LoginInput, type LoginOutcome, type VaultKey } from '@proov/auth-kit';
import { BrowserSession } from '@proov/browser';
import { schema, type Db } from '@proov/db';
import type { Storage } from '@proov/storage';
import { and, asc, eq, inArray, isNotNull, lt } from 'drizzle-orm';

type LoginRow = typeof schema.siteLogins.$inferSelect;

/** What the API and dashboard may see of a login: everything except the secret. */
export interface LoginSummary {
  id: string;
  role: string;
  loginUrl: string;
  username: string;
  lastUsedAt: Date | null;
  lastOk: boolean | null;
  lastMessage: string | null;
  deleteAfter: Date | null;
  createdAt: Date;
  updatedAt: Date;
  /** False when the password was saved under a different vault key and must be entered again. */
  passwordReadable?: boolean;
}

export const summarizeLogin = ({ secret, projectId: _projectId, ...rest }: LoginRow, vk?: VaultKey): LoginSummary => ({
  ...rest,
  ...(vk ? { passwordReadable: secret.kid === vk.id } : {}),
});

/** Role names are the customer's own words; kept short and plain so they read well in reports. */
export const ROLE_NAME = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,29}$/u;

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, '');

/** Why a login page address cannot be used for this site, or null when it can. The login page
 *  must be on the site (or one of its subdomains) — the vault never logs into other sites — and
 *  must use HTTPS unless it is a local development address. */
export function loginUrlProblem(loginUrl: string, origin: string, opts: { allowHttp: boolean }): string | null {
  let u: URL;
  let o: URL;
  try {
    u = new URL(loginUrl);
    o = new URL(origin);
  } catch {
    return 'the login page must be a full address, like https://yoursite.com/login';
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'the login page must be an http(s) address';
  if (u.username || u.password) return 'put the username and password in their own fields, not in the address';
  const site = bareHost(o.hostname);
  const host = bareHost(u.hostname);
  if (host !== site && !host.endsWith(`.${site}`)) return `the login page must be on ${site} (or one of its subdomains)`;
  if (u.protocol === 'http:' && !opts.allowHttp) return 'the login page must use HTTPS — passwords are never sent over plain HTTP';
  return null;
}

export async function listLogins(db: Db, projectId: string, vk?: VaultKey): Promise<LoginSummary[]> {
  const rows = await db.select().from(schema.siteLogins).where(eq(schema.siteLogins.projectId, projectId)).orderBy(asc(schema.siteLogins.createdAt));
  return rows.map((r) => summarizeLogin(r, vk));
}

export interface LoginFields {
  role: string;
  loginUrl: string;
  username: string;
  /** Required for a new role; leave out to keep the saved password. */
  password?: string;
  /** Delete automatically after this many days; null keeps it until it is deleted. */
  keepDays: number | null;
}

/** Add a login, or replace the one with the same role. */
export async function saveLogin(db: Db, vk: VaultKey, projectId: string, f: LoginFields, now = new Date()): Promise<LoginSummary> {
  const [existing] = await db
    .select()
    .from(schema.siteLogins)
    .where(and(eq(schema.siteLogins.projectId, projectId), eq(schema.siteLogins.role, f.role)))
    .limit(1);
  const secret = f.password ? seal(f.password, vk, projectId) : null;
  const values = {
    loginUrl: f.loginUrl,
    username: f.username,
    deleteAfter: f.keepDays === null ? null : new Date(now.getTime() + f.keepDays * 86_400_000),
    updatedAt: now,
    // A changed password, account or address has not been tried yet.
    ...(secret || existing?.loginUrl !== f.loginUrl || existing?.username !== f.username ? { lastOk: null, lastMessage: null } : {}),
  };
  let row: LoginRow | undefined;
  if (existing) {
    [row] = await db
      .update(schema.siteLogins)
      .set({ ...values, ...(secret ? { secret } : {}) })
      .where(eq(schema.siteLogins.id, existing.id))
      .returning();
  } else {
    if (!secret) throw new Error('a password is required for a new login');
    [row] = await db.insert(schema.siteLogins).values({ projectId, role: f.role, ...values, secret }).returning();
  }
  return summarizeLogin(row!, vk);
}

export async function deleteLogin(db: Db, projectId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(schema.siteLogins)
    .where(and(eq(schema.siteLogins.projectId, projectId), eq(schema.siteLogins.id, id)))
    .returning({ id: schema.siteLogins.id });
  return rows.length > 0;
}

/** Object-store key of the screenshot taken after a test login (it may show the account). */
export const loginShotKey = (loginId: string) => `logins/${loginId}/landing.jpg`;

/** Delete logins whose keep period ended (customers choose 1–90 days, or until deleted), with
 *  their screenshots. */
export async function purgeExpiredLogins(db: Db, opts: { storage?: Storage; now?: Date } = {}): Promise<number> {
  const rows = await db
    .delete(schema.siteLogins)
    .where(and(isNotNull(schema.siteLogins.deleteAfter), lt(schema.siteLogins.deleteAfter, opts.now ?? new Date())))
    .returning({ id: schema.siteLogins.id });
  for (const r of rows) {
    await opts.storage?.delete(loginShotKey(r.id)).catch((e: unknown) => console.warn(`[logins] could not delete a login screenshot: ${(e as Error).message}`));
  }
  return rows.length;
}

/** Logins a scan should use (all of the project's, or the named roles), with expired ones gone. */
export async function loginsForScan(db: Db, projectId: string, roles?: string[], storage?: Storage): Promise<LoginRow[]> {
  await purgeExpiredLogins(db, storage ? { storage } : {});
  const where = roles?.length ? and(eq(schema.siteLogins.projectId, projectId), inArray(schema.siteLogins.role, roles)) : eq(schema.siteLogins.projectId, projectId);
  return db.select().from(schema.siteLogins).where(where).orderBy(asc(schema.siteLogins.createdAt));
}

/** The login with its password opened — for the login executor only, never for output. */
export function openLogin(row: LoginRow, vk: VaultKey): LoginInput {
  return { loginUrl: row.loginUrl, username: row.username, password: unseal(row.secret, vk, row.projectId) };
}

export async function recordLoginResult(db: Db, id: string, out: Pick<LoginOutcome, 'ok' | 'message'>): Promise<void> {
  await db.update(schema.siteLogins).set({ lastOk: out.ok, lastMessage: out.message, lastUsedAt: new Date() }).where(eq(schema.siteLogins.id, id));
}

export interface LoginTestResult {
  ok: boolean;
  message: string;
  landingUrl: string;
  ms: number;
  /** Object-store key of a screenshot of the first page after logging in. */
  shotKey?: string;
}

/** Try a saved login now in a fresh browser ("Test login" in the dashboard). */
export async function testSavedLogin(
  db: Db,
  vk: VaultKey,
  projectId: string,
  id: string,
  opts: { allowPrivate: boolean; storage?: Storage },
): Promise<LoginTestResult | null> {
  const [row] = await db
    .select()
    .from(schema.siteLogins)
    .where(and(eq(schema.siteLogins.projectId, projectId), eq(schema.siteLogins.id, id)));
  if (!row) return null;
  let input: LoginInput;
  try {
    input = openLogin(row, vk);
  } catch (e) {
    const out = { ok: false, message: (e as Error).message, landingUrl: row.loginUrl, ms: 0 };
    await recordLoginResult(db, row.id, out);
    return out;
  }
  const session = new BrowserSession();
  await session.open();
  try {
    const ctx = await session.newContext({ allowPrivate: opts.allowPrivate });
    const out = await performLogin(ctx, input);
    let shotKey: string | undefined;
    if (out.ok && opts.storage) {
      // What Proov sees once logged in: the customer checks it is the right account.
      const page = await ctx.newPage();
      try {
        await page.goto(out.landingUrl, { waitUntil: 'load', timeout: 20_000 });
        const key = loginShotKey(row.id);
        await opts.storage.put(key, await page.screenshot({ type: 'jpeg', quality: 70 }), 'image/jpeg');
        shotKey = key;
      } catch (e) {
        console.warn(`[logins] landing screenshot failed: ${(e as Error).message.split('\n')[0]}`);
      }
    }
    await ctx.close();
    await recordLoginResult(db, row.id, out);
    return { ok: out.ok, message: out.message, landingUrl: out.landingUrl, ms: out.ms, ...(shotKey ? { shotKey } : {}) };
  } finally {
    await session.close();
  }
}

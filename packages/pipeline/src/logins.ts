// Site logins — the test accounts a customer gives us, one per role ("customer", "admin").
// Stored sealed (envelope encryption, @proov/auth-kit vault); the password — and the
// authenticator setup key for accounts with two-step login — are opened only here, inside the
// worker, at the moment the login form is filled. Nothing in this module returns, logs or stores
// them in readable form.

import {
  checkSession,
  hasPasswordField,
  looksLikeSignIn,
  mailSource,
  parseSession,
  parseTotp,
  performLogin,
  seal,
  unseal,
  type Inbox,
  type LoginInput,
  type LoginOutcome,
  type SessionState,
  type TotpConfig,
  type VaultKey,
} from '@proov/auth-kit';
import { BrowserSession, type ContextOptions } from '@proov/browser';
import { siteLinks } from '@proov/crawler';
import { FEW_LINKS } from '@proov/profiler';
import { inboxAddress } from '@proov/core/inbox';
import { schema, type Db } from '@proov/db';
import { gatekeeperCheck } from '@proov/gatekeeper';
import { guardedFetch, isPrivateOrReservedHost, readCappedText } from '@proov/safety';
import type { Storage } from '@proov/storage';
import type { RoleCredentials } from './role-session.js';
import { and, asc, eq, inArray, isNotNull, lt } from 'drizzle-orm';

type LoginRow = typeof schema.siteLogins.$inferSelect;

/** The test inbox that receives sign-in emails, and the domain of its addresses. */
export interface TestInbox {
  inbox: Inbox;
  domain: string;
}

/** What the API and dashboard may see of a login: everything except the secret. */
export interface LoginSummary {
  id: string;
  entryChoice: string | null;
  role: string;
  loginUrl: string;
  username: string;
  lastUsedAt: Date | null;
  lastOk: boolean | null;
  lastMessage: string | null;
  deleteAfter: Date | null;
  createdAt: Date;
  updatedAt: Date;
  /** The account uses two-step login and its authenticator setup key is saved. */
  authenticator: boolean;
  /** Sign-in codes or links come by email to the login's Proov inbox address. */
  emailLogin: boolean;
  /** False when the password (or setup key) was saved under a different vault key and must be
   *  entered again. */
  passwordReadable?: boolean;
}

export const summarizeLogin = ({ secret, totp, projectId: _projectId, ...rest }: LoginRow, vk?: VaultKey): LoginSummary => ({
  ...rest,
  authenticator: !!totp,
  ...(vk ? { passwordReadable: secret.kid === vk.id && (!totp || totp.kid === vk.id) } : {}),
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

/** Does the site open with a login page — a redirect to a sign-in address, or a password field on
 *  its first page? Asked before a site's first scan, so the owner can add a test login instead of
 *  getting a report about the login page alone. Read-only: the safety check's request, plus one
 *  load of the page it ends on. */
export async function detectLoginWall(
  target: string,
  opts: {
    trustTargets: boolean;
    userAgent: string;
    fetchImpl?: typeof fetch;
    /** The page as a browser draws it (drawPage), for an app whose sign-in form only its scripts draw; null when none is free. */
    draw?: (url: string, allowPrivate: boolean) => Promise<{ finalUrl: string; body: string | null } | null>;
  },
): Promise<{ loginWall: boolean; loginUrl?: string }> {
  if (!/^https?:\/\//i.test(target)) return { loginWall: false };
  const host = new URL(target).hostname;
  const allowPrivate = (host === 'localhost' || isPrivateOrReservedHost(host)) && opts.trustTargets;
  const gate = await gatekeeperCheck(target, { allowPrivate, userAgent: opts.userAgent, ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}) });
  if (gate.verdict !== 'safe' || !gate.finalUrl) return { loginWall: false };
  if (looksLikeSignIn(gate.finalUrl)) return { loginWall: true, loginUrl: gate.finalUrl };
  try {
    const res = await (opts.fetchImpl ?? guardedFetch({ allowPrivate }))(gate.finalUrl, { headers: { 'user-agent': opts.userAgent }, signal: AbortSignal.timeout(15_000) });
    const html = (await readCappedText(res, 500_000)).text;
    if (hasPasswordField(html)) return { loginWall: true, loginUrl: gate.finalUrl };
    // A page drawn by scripts shows its sign-in form only in a browser: HTML with almost no links is such a page.
    if (opts.draw && siteLinks(html, gate.finalUrl, target).length < FEW_LINKS) {
      const drawn = await opts.draw(gate.finalUrl, allowPrivate);
      if (drawn && (looksLikeSignIn(drawn.finalUrl) || hasPasswordField(drawn.body ?? ''))) return { loginWall: true, loginUrl: drawn.finalUrl };
    }
  } catch (e) {
    // The safety check already reached the site; a failed second read only means "not detected".
    console.warn(`[logins] login-page check could not read ${gate.finalUrl}: ${(e as Error).message}`);
  }
  return { loginWall: false };
}

/** A page as a browser draws it, in a browser of its own; null when it could not be drawn. */
export async function drawPage(url: string, ctxOpts: ContextOptions): Promise<{ finalUrl: string; body: string | null } | null> {
  const browser = new BrowserSession();
  try {
    await browser.open();
    const page = await browser.render(await browser.newContext(ctxOpts), url);
    return { finalUrl: page.finalUrl, body: page.body };
  } catch (e) {
    console.warn(`[logins] the page could not be drawn in a browser: ${(e as Error).message.split('\n')[0]}`);
    return null;
  } finally {
    await browser.close().catch((e: unknown) => console.warn(`[logins] closing the drawing browser failed: ${(e as Error).message}`));
  }
}

export async function listLogins(db: Db, projectId: string, vk?: VaultKey): Promise<LoginSummary[]> {
  const rows = await db.select().from(schema.siteLogins).where(eq(schema.siteLogins.projectId, projectId)).orderBy(asc(schema.siteLogins.createdAt));
  return rows.map((r) => summarizeLogin(r, vk));
}

export interface LoginFields {
  role: string;
  loginUrl: string;
  /** Required for password logins; for a saved session, an optional label of the account. */
  username?: string;
  /** Required for a new role; leave out to keep the saved password. */
  password?: string;
  /** Authenticator setup key or otpauth:// link; null removes it, leave out to keep it. */
  totp?: string | null;
  /** Sign-in codes or links arrive by email (the password may then be empty: email-only login). */
  emailLogin?: boolean;
  /** 'session': a pasted signed-in session (for sites whose only sign-in is Google / Microsoft);
   *  `loginUrl` is then a page only the signed-in account can open. */
  kind?: 'password' | 'session';
  /** The pasted session (cookie export, Cookie header or storage state); required for a new
   *  session login, left out to keep the saved one. */
  session?: string;
  /** After signing in, the workspace, organization or branch to choose; null clears it, left out keeps it. */
  entryChoice?: string | null;
  /** Delete automatically after this many days; null keeps it until it is deleted. Left out:
   *  an existing login keeps its date, a new one gets 30 days. */
  keepDays?: number | null;
}

/** Add a login, or replace the one with the same role. */
export async function saveLogin(db: Db, vk: VaultKey, projectId: string, f: LoginFields, now = new Date()): Promise<LoginSummary> {
  const [existing] = await db
    .select()
    .from(schema.siteLogins)
    .where(and(eq(schema.siteLogins.projectId, projectId), eq(schema.siteLogins.role, f.role)))
    .limit(1);
  const kind = f.kind ?? existing?.kind ?? 'password';
  if (kind === 'session') return saveSessionLogin(db, vk, projectId, f, existing, now);
  const username = f.username ?? '';
  if (!username) throw new Error('enter the username or email of the test account');
  const secret = f.password ? seal(f.password, vk, projectId) : null;
  // A login switched from a saved session to a password needs the password itself.
  const fromSession = existing?.kind === 'session';
  if (fromSession && !secret && !f.emailLogin) throw new Error('enter the password for this account');
  let totp: LoginRow['totp'] | undefined;
  if (f.totp === null) totp = null;
  else if (f.totp !== undefined) {
    const cfg = parseTotp(f.totp);
    if ('error' in cfg) throw new Error(`authenticator setup key: ${cfg.error}`);
    totp = seal(JSON.stringify(cfg), vk, projectId);
  }
  const values = {
    kind: 'password',
    ...(fromSession ? { sessionExpiresAt: null, ...(secret ? {} : { secret: seal('', vk, projectId) }) } : {}),
    loginUrl: f.loginUrl,
    username,
    ...(f.keepDays !== undefined || !existing ? { deleteAfter: f.keepDays === null ? null : new Date(now.getTime() + (f.keepDays ?? 30) * 86_400_000) } : {}),
    updatedAt: now,
    ...(totp !== undefined ? { totp } : {}),
    ...(f.emailLogin !== undefined ? { emailLogin: f.emailLogin } : {}),
    ...(f.entryChoice !== undefined ? { entryChoice: f.entryChoice } : {}),
    // A changed password, setup key, sign-in method, account or address has not been tried yet.
    ...(secret || totp !== undefined || (f.emailLogin !== undefined && f.emailLogin !== existing?.emailLogin) || existing?.loginUrl !== f.loginUrl || existing?.username !== username
      ? { lastOk: null, lastMessage: null }
      : {}),
  };
  let row: LoginRow | undefined;
  if (existing) {
    [row] = await db
      .update(schema.siteLogins)
      .set({ ...values, ...(secret ? { secret } : {}) })
      .where(eq(schema.siteLogins.id, existing.id))
      .returning();
  } else {
    // A site that signs in by email link or code only has no password: an empty one is sealed.
    if (!secret && !f.emailLogin) throw new Error('a password is required for a new login (or turn on email sign-in for sites that log in by email only)');
    [row] = await db
      .insert(schema.siteLogins)
      .values({ projectId, role: f.role, ...values, secret: secret ?? seal('', vk, projectId) })
      .returning();
  }
  return summarizeLogin(row!, vk);
}

async function saveSessionLogin(db: Db, vk: VaultKey, projectId: string, f: LoginFields, existing: LoginRow | undefined, now: Date): Promise<LoginSummary> {
  let secret: LoginRow['secret'] | null = null;
  let sessionExpiresAt: Date | null | undefined;
  if (f.session) {
    const parsed = parseSession(f.session, f.loginUrl);
    if ('error' in parsed) throw new Error(`session: ${parsed.error}`);
    secret = seal(JSON.stringify(parsed.state), vk, projectId);
    sessionExpiresAt = parsed.expiresAt;
  } else if (!existing || existing.kind !== 'session') {
    throw new Error('paste the signed-in session for this account');
  }
  const values = {
    kind: 'session',
    loginUrl: f.loginUrl,
    username: f.username || 'saved session',
    emailLogin: false,
    totp: null,
    ...(f.keepDays !== undefined || !existing ? { deleteAfter: f.keepDays === null ? null : new Date(now.getTime() + (f.keepDays ?? 30) * 86_400_000) } : {}),
    ...(secret ? { secret, sessionExpiresAt: sessionExpiresAt ?? null } : {}),
    ...(f.entryChoice !== undefined ? { entryChoice: f.entryChoice } : {}),
    updatedAt: now,
    ...(secret || existing?.loginUrl !== f.loginUrl ? { lastOk: null, lastMessage: null } : {}),
  };
  const [row] = existing
    ? await db.update(schema.siteLogins).set(values).where(eq(schema.siteLogins.id, existing.id)).returning()
    : await db.insert(schema.siteLogins).values({ projectId, role: f.role, ...values, secret: secret! }).returning();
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
/** How a saved login signs in, opened for the worker: a password login or a pasted session. */
export function openCredentials(row: LoginRow, vk: VaultKey, inbox?: TestInbox): RoleCredentials {
  if (row.kind === 'session') return { kind: 'session', state: JSON.parse(unseal(row.secret, vk, row.projectId)) as SessionState, checkUrl: row.loginUrl };
  return { kind: 'password', input: openLogin(row, vk, inbox) };
}

export function openLogin(row: LoginRow, vk: VaultKey, inbox?: TestInbox): LoginInput {
  if (row.kind === 'session') throw new Error('this login is a saved session, not a password login');
  if (row.emailLogin && !inbox) throw new Error('this login gets its sign-in codes by email, but this Proov server has no test inbox set up');
  const totp = row.totp ? (JSON.parse(unseal(row.totp, vk, row.projectId)) as TotpConfig) : undefined;
  return {
    loginUrl: row.loginUrl,
    username: row.username,
    password: unseal(row.secret, vk, row.projectId),
    ...(totp ? { totp } : {}),
    ...(row.emailLogin && inbox ? { mail: mailSource(inbox.inbox, inboxAddress(row.projectId, row.role, inbox.domain), row.loginUrl) } : {}),
  };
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
  opts: { allowPrivate: boolean; storage?: Storage; inbox?: TestInbox; siteHeaders?: ContextOptions['siteHeaders'] },
): Promise<LoginTestResult | null> {
  const [row] = await db
    .select()
    .from(schema.siteLogins)
    .where(and(eq(schema.siteLogins.projectId, projectId), eq(schema.siteLogins.id, id)));
  if (!row) return null;
  let creds: RoleCredentials;
  try {
    creds = openCredentials(row, vk, opts.inbox);
  } catch (e) {
    const out = { ok: false, message: (e as Error).message, landingUrl: row.loginUrl, ms: 0 };
    await recordLoginResult(db, row.id, out);
    return out;
  }
  const session = new BrowserSession();
  await session.open();
  try {
    const ctx = await session.newContext({
      allowPrivate: opts.allowPrivate,
      ...(opts.siteHeaders ? { siteHeaders: opts.siteHeaders } : {}),
      ...(creds.kind === 'session' ? { storageState: creds.state } : {}),
    });
    const out = creds.kind === 'password' ? await performLogin(ctx, creds.input) : await checkSession(ctx, creds.checkUrl);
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

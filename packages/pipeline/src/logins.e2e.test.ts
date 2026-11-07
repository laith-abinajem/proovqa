// End to end: a scan with a saved test login. A local site has a public part and an account
// area behind a login form; its sessions expire after a few page loads (so Proov must notice and
// log in again), and its account page links to "log out" and "cancel order" (which Proov must
// never open). Needs Postgres (proov_test) and Chromium — both in CI.

import { mkdtempSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryInbox, parseTotp, totpCode, vaultKeyFrom, type TotpConfig } from '@proov/auth-kit';
import { inboxAddress } from '@proov/core/inbox';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listLogins, saveLogin } from './logins.js';
import { createScan } from './project.js';
import { buildReportData } from './report-data.js';
import { runScan, type LoginCoverage } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';

const USER = 'qa+customer@shop.test';
const PASS = 'Zebra-Lantern-42!';
/** Page loads a session survives before the site ends it. */
const SESSION_LOADS = 4;
// A staff account with two-step login (authenticator app).
const STAFF = 'qa+staff@shop.test';
const STAFF_KEY = 'KRSXG5CTMVRXEZLUKN2XAZLSKNSWC4TF';
const staffTotp = parseTotp(STAFF_KEY) as TotpConfig;
const pending = new Set<string>();
// Accounts registered with their Proov inbox address get a code by email after the password.
const inbox = new MemoryInbox();
const INBOX_DOMAIN = 'inbox.test';
const emailCodes = new Map<string, string>();

const db = createDb(TEST_DB_URL);
const vaultKey = vaultKeyFrom('e2e-vault-key-0123456789abcdef0123');
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-login-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
const sessions = new Map<string, number>();
const hits: string[] = [];
let logins = 0;
let server: Server;
let base = '';

const doc = (title: string | null, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${title ? `<title>${title}</title>` : ''}<meta name="description" content="Test shop"></head><body><main>${body}</main></body></html>`;
const readBody = (req: IncomingMessage) =>
  new Promise<URLSearchParams>((resolve) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => resolve(new URLSearchParams(s)));
  });

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    hits.push(`${req.method} ${url.pathname}`);
    const send = (status: number, html: string, headers: Record<string, string> = {}) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers }).end(html);
    const redirect = (to: string, headers: Record<string, string> = {}) => res.writeHead(302, { location: to, ...headers }).end();
    const sid = /(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie ?? '')?.[1];
    // Each logged-in page load uses up the session a little; at zero the site logs it out.
    const loggedIn = () => {
      const left = sid ? sessions.get(sid) : undefined;
      if (!sid || left === undefined) return false;
      if (left <= 0) {
        sessions.delete(sid);
        return false;
      }
      sessions.set(sid, left - 1);
      return true;
    };
    const nav = '<nav><a href="/">Home</a> <a href="/about">About</a> <a href="/login">Log in</a> <a href="/account">My account</a></nav>';

    switch (`${req.method} ${url.pathname}`) {
      case 'GET /':
        return send(200, doc('Test shop', `${nav}<h1>Welcome</h1><p>We sell tests.</p>`));
      case 'GET /about':
        return send(200, doc('About us', `${nav}<h1>About</h1><p>A small shop.</p>`));
      case 'GET /login':
        return send(200, doc('Log in', `${nav}<h1>Log in</h1><form method="post" action="/login"><label>Email <input type="email" name="email" autocomplete="username"></label><label>Password <input type="password" name="password" autocomplete="current-password"></label><button type="submit">Log in</button></form>`));
      case 'POST /login': {
        const p = await readBody(req);
        if (p.get('email') === STAFF && p.get('password') === PASS) {
          // Password right: ask for the authenticator code before logging in.
          const id = randomBytes(8).toString('hex');
          pending.add(id);
          return send(200, doc('Two-step verification', `<form method="post" action="/login/code"><input type="hidden" name="pending" value="${id}"><label>Authentication code <input name="otp" autocomplete="one-time-code" inputmode="numeric"></label><button type="submit">Verify</button></form>`));
        }
        const email = p.get('email') ?? '';
        if (email.endsWith(`@${INBOX_DOMAIN}`) && p.get('password') === PASS) {
          const code = String(100000 + Math.floor(Math.random() * 900000));
          const id = randomBytes(8).toString('hex');
          emailCodes.set(id, code);
          inbox.deliver(email, { subject: 'Your sign-in code', text: `Your Test shop sign-in code is ${code}. It expires in 10 minutes.` });
          return send(200, doc('Check your email', `<p>We sent a 6-digit code to your email.</p><form method="post" action="/login/email"><input type="hidden" name="pending" value="${id}"><input name="code" inputmode="numeric"><button type="submit">Verify</button></form>`));
        }
        if (p.get('email') !== USER || p.get('password') !== PASS) {
          return send(200, doc('Log in', `${nav}<p class="error" role="alert">Wrong email or password.</p><form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"><button type="submit">Log in</button></form>`));
        }
        logins++;
        const id = randomBytes(8).toString('hex');
        sessions.set(id, SESSION_LOADS);
        return redirect('/account', { 'set-cookie': `sid=${id}; Path=/; HttpOnly; SameSite=Lax` });
      }
      case 'POST /login/code': {
        const p = await readBody(req);
        const id = p.get('pending') ?? '';
        const code = p.get('otp');
        if (!pending.has(id) || ![Date.now(), Date.now() - 30_000].some((t) => totpCode(staffTotp, t) === code)) {
          return send(200, doc('Two-step verification', '<p class="error">Invalid code.</p>'));
        }
        pending.delete(id);
        logins++;
        const sid = randomBytes(8).toString('hex');
        sessions.set(sid, SESSION_LOADS);
        return redirect('/account', { 'set-cookie': `sid=${sid}; Path=/; HttpOnly; SameSite=Lax` });
      }
      case 'POST /login/email': {
        const p = await readBody(req);
        const id = p.get('pending') ?? '';
        if (!emailCodes.has(id) || emailCodes.get(id) !== p.get('code')) return send(200, doc('Check your email', '<p class="error">Wrong code.</p>'));
        emailCodes.delete(id);
        logins++;
        const sid = randomBytes(8).toString('hex');
        sessions.set(sid, SESSION_LOADS);
        return redirect('/account', { 'set-cookie': `sid=${sid}; Path=/; HttpOnly; SameSite=Lax` });
      }
      case 'GET /account':
        if (!loggedIn()) return redirect('/login');
        return send(
          200,
          doc(
            'My account',
            `${nav}<h1>My account</h1><ul><li><a href="/account/orders">Orders</a></li><li><a href="/account/settings">Settings</a></li><li><a href="/orders/7/cancel">Cancel order 7</a></li><li><a href="/logout">Log out</a></li></ul><button type="button" onclick="location.href='/logout'">Sign out</button>`,
          ),
        );
      case 'GET /account/orders':
        // Planted bug: the page has no <title>.
        if (!loggedIn()) return redirect('/login');
        return send(200, doc(null, `${nav}<h1>Your orders</h1><p>Order 7 — shipped.</p>`));
      case 'GET /account/settings':
        // Planted bug: a block wider than any phone. Its "change password" field must not be
        // mistaken for the login form.
        if (!loggedIn()) return redirect('/login');
        return send(
          200,
          doc('Settings', `${nav}<h1>Settings</h1><div style="width:900px;background:#eee">Wide panel</div><form method="post" action="/account/password"><label>New password <input type="password" name="new"></label><button>Save</button></form>`),
        );
      case 'GET /app/board': {
        // A single-page app: the same address answers 200 for everyone — a visitor gets an empty
        // shell, the account its board (planted bug: a block wider than any phone).
        if (!loggedIn()) return send(200, doc('Board', `${nav}<div id="app">Loading…</div>`));
        return send(200, doc('Board', `${nav}<h1>Board</h1><div style="width:900px;background:#eee">Columns</div>`));
      }
      case 'GET /login-wide':
        // The login form is there on a computer only: on a phone the page hides it, and (unlike the
        // other pages) no "Log in" link leads to a form a phone shows.
        return send(200, doc('Log in', `<style>@media (max-width:600px){form{display:none}}</style><h1>Log in</h1><form method="post" action="/login"><label>Email <input type="email" name="email" autocomplete="username"></label><label>Password <input type="password" name="password" autocomplete="current-password"></label><button type="submit">Log in</button></form>`));
      case 'GET /logout':
        if (sid) sessions.delete(sid);
        return redirect('/');
      case 'GET /orders/7/cancel':
        return redirect('/account');
      default:
        return send(404, doc('Not found', '<h1>Not found</h1>'));
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await freshSite(db, base);
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

/** A queued scan of the local site whose project starts with no saved logins (every test here
 *  scans the same address, so they share the project). */
async function freshScan(options: { maxPages: number; maxFullPages: number; onlyPage?: boolean }, path = '/') {
  const scanId = await createScan(db, `${base}${path}`, { ...options, envType: 'production' });
  const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  await db.delete(schema.siteLogins).where(eq(schema.siteLogins.projectId, scan!.projectId));
  return { scanId, projectId: scan!.projectId };
}

const run = (scanId: string) =>
  runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 8, maxFullPages: 2 }, vaultKey, inbox: { inbox, domain: INBOX_DOMAIN } });

describe('scanning behind a test login (end to end)', () => {
  it('tests the account pages logged in, logs in again when the site ends the session, and never logs out or cancels', async () => {
    const { scanId, projectId } = await freshScan({ maxPages: 8, maxFullPages: 2 });
    await saveLogin(db, vaultKey, projectId, { role: 'customer', loginUrl: `${base}/login`, username: USER, password: PASS, keepDays: 30 });

    const out = await run(scanId);
    expect(out.error).toBeUndefined();
    expect(out.status).toBe('done');

    // The account pages were tested as the customer.
    const results = await db
      .select({ url: schema.pages.url, role: schema.pageResults.role, notTested: schema.pageResults.notTestedReason })
      .from(schema.pageResults)
      .innerJoin(schema.pages, eq(schema.pages.id, schema.pageResults.pageId))
      .where(eq(schema.pageResults.scanId, scanId));
    const asCustomer = results.filter((r) => r.role === 'customer');
    expect(asCustomer.map((r) => r.url).sort()).toEqual([`${base}/account`, `${base}/account/orders`, `${base}/account/settings`]);
    expect(asCustomer.filter((r) => r.notTested?.includes('logged'))).toEqual([]);

    // Bugs that only exist behind the login are found, with the login as the first step.
    const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
    const title = findings.find((f) => f.ruleId === 'seo-title-missing' && f.url === `${base}/account/orders`);
    expect(title, 'missing <title> on the orders page').toBeDefined();
    expect(title!.steps[0]).toBe('Log in as the "customer" test account');
    expect(findings.some((f) => f.ruleId === 'responsive-overflow' && f.url === `${base}/account/settings`)).toBe(true);

    // The session ran out during the scan; Proov logged in again instead of testing the login page.
    const [done] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    const cov = done!.coverage as { logins: LoginCoverage[]; context: { loggedInAs: string[] }; notCovered: string[] };
    expect(cov.logins).toHaveLength(1);
    expect(cov.logins[0]).toMatchObject({ role: 'customer', ok: true, pages: 3 });
    expect(cov.logins[0]!.relogins).toBeGreaterThanOrEqual(1);
    // One login, a new one each time the site ended the session, and one more on a phone.
    expect(logins).toBe(1 + cov.logins[0]!.relogins + 1);
    expect((done!.coverage as { phone?: { logins?: { role: string; ok: boolean }[] } }).phone?.logins).toEqual([{ role: 'customer', ok: true }]);
    expect(findings.filter((f) => f.ruleId === 'mobile-login-fails')).toEqual([]);
    expect(cov.context.loggedInAs).toEqual(['customer']);
    expect(cov.notCovered.some((n) => n.includes('not opened while logged in as "customer"'))).toBe(true);

    // Safety: the log-out link and the "cancel order" link were never opened.
    expect(hits).not.toContain('GET /logout');
    expect(hits).not.toContain('GET /orders/7/cancel');

    // The password never leaves the vault: not in the scan, results, findings, report or audit log.
    const everything = JSON.stringify([
      done,
      await db.select().from(schema.pageResults).where(eq(schema.pageResults.scanId, scanId)),
      findings,
      await db.select().from(schema.auditLog),
      await db.select().from(schema.siteLogins).where(eq(schema.siteLogins.projectId, projectId)),
      await buildReportData(db, scanId, { assetSrc: (k) => k, hideSecurity: false }),
    ]);
    expect(everything).not.toContain(PASS);

    const [saved] = await listLogins(db, projectId, vaultKey);
    expect(saved).toMatchObject({ role: 'customer', lastOk: true, passwordReadable: true });
    expect(JSON.stringify(saved)).not.toContain('secret');
  }, 300_000);

  it('"This page": one screen of the app, opened with the test login — not the page the site opens after logging in', async () => {
    const { scanId, projectId } = await freshScan({ maxPages: 1, maxFullPages: 2, onlyPage: true }, '/account/settings');
    await saveLogin(db, vaultKey, projectId, { role: 'customer', loginUrl: `${base}/login`, username: USER, password: PASS, keepDays: 30 });

    const out = await run(scanId);
    expect(out.error).toBeUndefined();
    const results = await db
      .select({ url: schema.pages.url, role: schema.pageResults.role })
      .from(schema.pageResults)
      .innerJoin(schema.pages, eq(schema.pages.id, schema.pageResults.pageId))
      .where(eq(schema.pageResults.scanId, scanId));
    // Logged in: the address asked for, and only it (the site lands on /account after login).
    expect(results.filter((r) => r.role === 'customer').map((r) => r.url)).toEqual([`${base}/account/settings`]);
    // As a visitor: one page — what a visitor gets at that address (the login page).
    expect(results.filter((r) => !r.role)).toHaveLength(1);
    const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
    expect(findings.some((f) => f.ruleId === 'responsive-overflow' && f.url === `${base}/account/settings`)).toBe(true);
    expect(findings.some((f) => f.url === `${base}/account/orders`)).toBe(false);
  }, 300_000);

  it('"This page" on a single-page app: the address answers visitors too, and is still tested logged in', async () => {
    const { scanId, projectId } = await freshScan({ maxPages: 1, maxFullPages: 2, onlyPage: true }, '/app/board');
    await saveLogin(db, vaultKey, projectId, { role: 'customer', loginUrl: `${base}/login`, username: USER, password: PASS, keepDays: 30 });
    expect((await run(scanId)).error).toBeUndefined();
    const results = await db
      .select({ url: schema.pages.url, role: schema.pageResults.role })
      .from(schema.pageResults)
      .innerJoin(schema.pages, eq(schema.pages.id, schema.pageResults.pageId))
      .where(eq(schema.pageResults.scanId, scanId));
    expect(results.filter((r) => r.role === 'customer').map((r) => r.url)).toEqual([`${base}/app/board`]);
    expect(results.filter((r) => !r.role).map((r) => r.url)).toEqual([`${base}/app/board`]);
    const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
    expect(findings.some((f) => f.ruleId === 'responsive-overflow' && f.url === `${base}/app/board`)).toBe(true);
  }, 300_000);

  it('a login form a phone does not show: logging in fails on a phone, confirmed', async () => {
    const { scanId, projectId } = await freshScan({ maxPages: 4, maxFullPages: 1 });
    await saveLogin(db, vaultKey, projectId, { role: 'customer', loginUrl: `${base}/login-wide`, username: USER, password: PASS, keepDays: 30 });
    expect((await run(scanId)).error).toBeUndefined();
    const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
    const f = findings.find((x) => x.ruleId === 'mobile-login-fails');
    expect(f).toMatchObject({ type: 'bug', severity: 'S2', reproductions: 2, title: 'Logging in as "customer" fails on a phone' });
    const [done] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    expect((done!.coverage as { phone?: { logins?: { role: string; ok: boolean }[] } }).phone?.logins).toEqual([{ role: 'customer', ok: false }]);
  }, 300_000);

  it('logs in an account with two-step login using its authenticator setup key', async () => {
    const { scanId, projectId } = await freshScan({ maxPages: 6, maxFullPages: 1 });
    await saveLogin(db, vaultKey, projectId, { role: 'staff', loginUrl: `${base}/login`, username: STAFF, password: PASS, totp: STAFF_KEY, keepDays: 1 });

    const out = await run(scanId);
    expect(out.status).toBe('done');
    const [done] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    const cov = done!.coverage as { logins: LoginCoverage[] };
    expect(cov.logins[0]).toMatchObject({ role: 'staff', ok: true, pages: 3 });
    expect(cov.logins[0]!.message).toContain('authenticator code');
    expect(JSON.stringify(done)).not.toContain(STAFF_KEY);
  }, 300_000);

  it('logs in an account that gets a sign-in code by email, at its Proov inbox address', async () => {
    const { scanId, projectId } = await freshScan({ maxPages: 6, maxFullPages: 1 });
    const address = inboxAddress(projectId, 'editor', INBOX_DOMAIN);
    await saveLogin(db, vaultKey, projectId, { role: 'editor', loginUrl: `${base}/login`, username: address, password: PASS, emailLogin: true, keepDays: 1 });

    const out = await run(scanId);
    expect(out.status).toBe('done');
    const [done] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    const cov = done!.coverage as { logins: LoginCoverage[] };
    expect(cov.logins[0]).toMatchObject({ role: 'editor', ok: true, pages: 3 });
    expect(cov.logins[0]!.message).toContain('sign-in email');
    expect(inbox.size).toBe(0); // every used sign-in email was deleted
  }, 300_000);

  it('a wrong password is reported as a gap with a to-do, and the scan still finishes', async () => {
    const { scanId, projectId } = await freshScan({ maxPages: 4, maxFullPages: 1 });
    await saveLogin(db, vaultKey, projectId, { role: 'customer', loginUrl: `${base}/login`, username: USER, password: 'not-the-password', keepDays: 7 });

    const out = await run(scanId);
    expect(out.status).toBe('done');
    const [done] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    const cov = done!.coverage as { logins: LoginCoverage[]; notCovered: string[] };
    expect(cov.logins[0]).toMatchObject({ role: 'customer', ok: false, pages: 0 });
    expect(cov.logins[0]!.message).toContain('Wrong email or password.');
    expect(cov.notCovered.some((n) => n.startsWith('Pages behind the "customer" test login'))).toBe(true);

    const report = await buildReportData(db, scanId, { assetSrc: (k) => k, hideSecurity: false });
    expect(report?.todos?.map((t) => t.key)).toContain('fix-login:customer');
    expect((report?.pages ?? []).some((p) => p.role)).toBe(false);
  }, 300_000);
});

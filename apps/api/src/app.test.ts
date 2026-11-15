// Accounts and isolation, through the real app (app.inject) on its own test database: sign-up,
// email verification, sign-in and its limit, password reset; every route behind a sign-in; and
// one organization never reading or changing another's site, scan, finding or file.

import { mkdtempSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AiGateway, AllowanceExceededError, BudgetLedger, type Allowance, type ModelClient } from '@proov/ai-gateway';
import { totpCode, vaultKeyFrom } from '@proov/auth-kit';
import { loadConfig } from '@proov/config';
import { periodStart, type ScanQuestion } from '@proov/core';
import { closeDb, createDb, schema } from '@proov/db';
import type { EmailMessage, Notifier } from '@proov/notify';
import { giveScanBack, orgAllowance, saveTracker } from '@proov/pipeline';
import { createStorage } from '@proov/storage';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, PUBLIC_ROUTES } from './app.js';

import { API_TEST_DB_URL } from './test-db.js';
import { cleanTarget } from './context.js';

const db = createDb(API_TEST_DB_URL);
const mail: EmailMessage[] = [];
const alerts: Notifier = { email: async (m) => void mail.push(m), slack: async () => {}, teams: async () => {} };
const cfg = { ...loadConfig(), PUBLIC_BASE_URL: 'http://proov.test', LOCAL_DEV_TRUST_TARGETS: true, FOUNDER_EMAILS: 'Founder@Lessons.test' };
const ctx: Parameters<typeof buildApp>[0] = {
  cfg,
  db,
  storage: createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-api-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } }),
  vaultKey: vaultKeyFrom(cfg.VAULT_KEY),
  // A stand-in for the breached-password list: one password is known.
  breaches: async (password) => (password === 'password1234' ? 9_545_824 : 0),
};
let app: FastifyInstance;
let routes: { method: string; url: string }[];
let close: () => Promise<void>;
let ip = 0;

/** A request from its own address (the per-address sign-in limit stays out of the way). */
const call = (method: string, url: string, o: { cookie?: string; key?: string; body?: unknown; origin?: string; ua?: string } = {}) =>
  app.inject({
    method: method as 'GET',
    url,
    remoteAddress: `10.0.${Math.floor(++ip / 250)}.${ip % 250}`,
    headers: { ...(o.cookie ? { cookie: o.cookie } : {}), ...(o.key ? { authorization: `Bearer ${o.key}` } : {}), ...(o.origin ? { origin: o.origin } : {}), ...(o.ua ? { 'user-agent': o.ua } : {}) },
    ...(o.body !== undefined ? { payload: o.body as object } : {}),
  });

const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers['set-cookie'] ?? '').split(';')[0]!;
const lastLink = (to: string) => /https?:\/\/\S+/.exec([...mail].reverse().find((m) => m.to === to)?.text ?? '')?.[0] ?? '';
/** The token of the last link emailed to `to` (links open dashboard pages: /#/verify?token=…). */
const tokenSentTo = (to: string) => new URLSearchParams(lastLink(to).split('?')[1] ?? '').get('token') ?? '';
/** Opens the confirmation link: chooses the password and comes back signed in. */
const confirm = (to: string, password = 'a long enough password') => call('POST', '/api/auth/verify', { body: { token: tokenSentTo(to), password } });

/** Sign up, open the emailed link, and come back signed in. */
async function account(email: string, password = 'a long enough password'): Promise<string> {
  expect((await call('POST', '/api/auth/signup', { body: { email, company: email.split('@')[1] } })).json()).toEqual({ ok: true, next: 'verify' });
  const res = await confirm(email, password);
  expect(res.statusCode).toBe(200);
  return cookieOf(res);
}

beforeAll(async () => {
  // A clean installation: no accounts, one workspace that already holds scans.
  await db.execute(sql`TRUNCATE users, organizations, sign_in_limits, issue_patterns CASCADE`);
  await db.insert(schema.organizations).values({ name: 'Local workspace', plan: 'internal' });
  ({ app, routes, close } = await buildApp(ctx, alerts));
  await app.ready();
});

afterAll(async () => {
  await close();
  await closeDb(API_TEST_DB_URL);
});

describe('signing in', () => {
  it('the first account owns the workspace that was already there; later ones get their own', async () => {
    const first = await account('owner@shop.test');
    const me = (await call('GET', '/api/auth/me', { cookie: first })).json();
    expect(me).toMatchObject({ user: { email: 'owner@shop.test' }, org: { name: 'Local workspace' }, role: 'owner' });
    const second = await account('someone@other.test');
    expect((await call('GET', '/api/auth/me', { cookie: second })).json()).toMatchObject({ org: { name: 'other.test' }, role: 'owner' });
    // A company that calls itself "Local workspace" is still its own organization, on the free plan.
    await call('POST', '/api/auth/signup', { body: { email: 'boss@lookalike.test', company: 'Local workspace' } });
    const lookalike = (await call('GET', '/api/auth/me', { cookie: cookieOf(await confirm('boss@lookalike.test')) })).json();
    expect(lookalike.org.id).not.toBe(me.org.id);
    expect(lookalike.org.plan).toBe('free');
  });

  it("the password is chosen on the emailed link, so signing up first with someone else's address gains nothing", async () => {
    // Someone else signs up with this address: nobody can sign in, there is no password yet.
    await call('POST', '/api/auth/signup', { body: { email: 'new@shop.test', company: 'Not yours' } });
    const firstLink = tokenSentTo('new@shop.test');
    expect((await call('POST', '/api/auth/signin', { body: { email: 'new@shop.test', password: 'whatever they typed' } })).json()).toEqual({ error: 'wrong email or password' });
    // The owner of the inbox signs up too and opens their link: their password, their account.
    await call('POST', '/api/auth/signup', { body: { email: 'new@shop.test' } });
    expect((await confirm('new@shop.test', 'the inbox owner chose this')).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/signin', { body: { email: 'new@shop.test', password: 'the inbox owner chose this' } })).statusCode).toBe(200);
    // Every other confirmation link stopped working: the password is chosen once.
    expect((await call('POST', '/api/auth/verify', { body: { token: firstLink, password: 'someone else again' } })).statusCode).toBe(400);
    // Signing up again with a taken address: the same answer, and the owner gets an email.
    expect((await call('POST', '/api/auth/signup', { body: { email: 'owner@shop.test' } })).json()).toEqual({ ok: true, next: 'verify' });
    expect(mail.at(-1)).toMatchObject({ to: 'owner@shop.test', subject: 'You already have a Proov account' });
    // Wrong password and unknown address: one answer.
    const wrong = await call('POST', '/api/auth/signin', { body: { email: 'owner@shop.test', password: 'not the password' } });
    const unknown = await call('POST', '/api/auth/signin', { body: { email: 'nobody@shop.test', password: 'not the password' } });
    expect([wrong.statusCode, wrong.json()]).toEqual([401, { error: 'wrong email or password' }]);
    expect([unknown.statusCode, unknown.json()]).toEqual([401, { error: 'wrong email or password' }]);
    await call('POST', '/api/auth/signup', { body: { email: 'short@shop.test' } });
    expect((await confirm('short@shop.test', 'short')).statusCode).toBe(400);
    // A password known from data breaches is refused, and the link still works for a better one.
    expect((await confirm('short@shop.test', 'password1234')).json()).toEqual({ error: 'this password appears in 9,545,824 known data breaches — choose another one' });
    expect((await confirm('short@shop.test', 'a long and unusual phrase')).statusCode).toBe(200);
  });

  it('five wrong passwords lock the address for 15 minutes, even with the right one; a new password lifts it', async () => {
    await account('locked@shop.test', 'the right password!');
    for (let i = 0; i < 5; i++) await call('POST', '/api/auth/signin', { body: { email: 'locked@shop.test', password: `wrong ${i}` } });
    const right = await call('POST', '/api/auth/signin', { body: { email: 'locked@shop.test', password: 'the right password!' } });
    expect(right.statusCode).toBe(429);
    expect(right.json().error).toMatch(/too many wrong passwords — try again in 1[45] minute\(s\)/);
    // Guesses sent at the same moment share the same five: never more are checked.
    await account('parallel@shop.test');
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => call('POST', '/api/auth/signin', { body: { email: 'parallel@shop.test', password: `guess ${i}` } })));
    const checked = all.filter((r) => r.statusCode === 401).length;
    expect(checked).toBeLessThanOrEqual(5);
    expect(all.filter((r) => r.statusCode === 429).length).toBe(12 - checked);

    await call('POST', '/api/auth/forgot', { body: { email: 'locked@shop.test' } });
    const token = tokenSentTo('locked@shop.test');
    const reset = await call('POST', '/api/auth/reset', { body: { token, password: 'a brand new password' } });
    expect(reset.statusCode).toBe(200);
    expect((await call('GET', '/api/auth/me', { cookie: cookieOf(reset) })).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/signin', { body: { email: 'locked@shop.test', password: 'a brand new password' } })).statusCode).toBe(200);
    // The link works once.
    expect((await call('POST', '/api/auth/reset', { body: { token, password: 'yet another password' } })).statusCode).toBe(400);
  });

  it('your sessions are listed with their browser; you sign out one or every other; a new browser is emailed', async () => {
    const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36';
    const FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:131.0) Gecko/20100101 Firefox/131.0';
    await account('sam@sigma.test');
    const signin = async (ua: string) => cookieOf(await call('POST', '/api/auth/signin', { body: { email: 'sam@sigma.test', password: 'a long enough password' }, ua }));
    const before = mail.length;
    const a = await signin(CHROME); // the first sign-in with a password: nothing to compare with
    await signin(CHROME); // the same browser again: no email
    const c = await signin(FIREFOX); // a browser never seen on this account: its owner is told
    const sent = mail.slice(before).filter((m) => m.to === 'sam@sigma.test');
    expect(sent.map((m) => m.subject)).toEqual(['New sign-in to Proov']);
    expect(sent[0]!.text).toContain('from Firefox 131 on macOS');

    const list = (await call('GET', '/api/auth/sessions', { cookie: c })).json() as { id: string; device: string; current: boolean }[];
    expect(list).toHaveLength(4); // the confirmation link's session and three sign-ins
    expect(list.filter((x) => x.current).map((x) => x.device)).toEqual(['Firefox 131 on macOS']);
    const oneChrome = list.find((x) => !x.current && x.device === 'Chrome 151 on Windows')!;
    expect((await call('DELETE', `/api/auth/sessions/${oneChrome.id}`, { cookie: c })).statusCode).toBe(200);
    // Someone else cannot end it, or even find it.
    const other = await account('tess@sigma2.test');
    expect((await call('DELETE', `/api/auth/sessions/${list.find((x) => x.current)!.id}`, { cookie: other })).statusCode).toBe(404);
    expect((await call('POST', '/api/auth/sessions/end-others', { cookie: c, body: {} })).json()).toEqual({ ok: true, ended: 2 });
    expect((await call('GET', '/api/projects', { cookie: a })).statusCode).toBe(401);
    expect((await call('GET', '/api/projects', { cookie: c })).statusCode).toBe(200);
  });

  it('two-step sign-in: on with a right code, asked after the password, each code once, recovery codes once', async () => {
    const c = await account('tia@tau.test');
    const code = (secret: string, step: number) => totpCode({ secret, algorithm: 'SHA1', digits: 6, period: 30 }, step * 30_000);
    const now = Math.floor(Date.now() / 30_000);
    const { secret, uri } = (await call('POST', '/api/auth/two-step/setup', { cookie: c })).json() as { secret: string; uri: string };
    expect(uri).toBe(`otpauth://totp/Proov%3Atia%40tau.test?secret=${secret}&issuer=Proov&algorithm=SHA1&digits=6&period=30`);
    expect((await call('POST', '/api/auth/two-step/enable', { cookie: c, body: { code: '000000' } })).statusCode).toBe(400);
    const on = (await call('POST', '/api/auth/two-step/enable', { cookie: c, body: { code: code(secret, now) } })).json() as { recoveryCodes: string[] };
    expect(on.recoveryCodes).toHaveLength(10);
    expect(on.recoveryCodes[0]).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
    expect((await call('GET', '/api/auth/me', { cookie: c })).json()).toMatchObject({ user: { twoStep: true } });
    expect(mail.at(-1)).toMatchObject({ to: 'tia@tau.test', subject: 'Two-step sign-in is on for your Proov account' });

    // The password alone is not enough: a ticket waits for the code, and no session is made.
    const signin = async () => {
      const r = await call('POST', '/api/auth/signin', { body: { email: 'tia@tau.test', password: 'a long enough password' } });
      expect(r.headers['set-cookie']).toBeUndefined();
      return (r.json() as { next: string; ticket: string }).ticket;
    };
    const t1 = await signin();
    expect((await call('POST', '/api/auth/two-step/verify', { body: { ticket: t1, code: '123456' } })).statusCode).toBe(401);
    // The code that turned it on was used: it is never accepted again.
    expect((await call('POST', '/api/auth/two-step/verify', { body: { ticket: t1, code: code(secret, now) } })).statusCode).toBe(401);
    const ok = await call('POST', '/api/auth/two-step/verify', { body: { ticket: t1, code: code(secret, now + 1) } });
    expect(ok.statusCode).toBe(200);
    expect((await call('GET', '/api/auth/me', { cookie: cookieOf(ok) })).statusCode).toBe(200);
    // A ticket works once.
    expect((await call('POST', '/api/auth/two-step/verify', { body: { ticket: t1, code: on.recoveryCodes[0] } })).statusCode).toBe(400);

    // A recovery code instead of the app: once only.
    const t2 = await signin();
    expect((await call('POST', '/api/auth/two-step/verify', { body: { ticket: t2, code: on.recoveryCodes[0]!.toLowerCase() } })).statusCode).toBe(200);
    const t3 = await signin();
    expect((await call('POST', '/api/auth/two-step/verify', { body: { ticket: t3, code: on.recoveryCodes[0] } })).statusCode).toBe(401);

    // Turning it off takes a code too.
    expect((await call('POST', '/api/auth/two-step/disable', { cookie: c, body: { code: 'nope' } })).statusCode).toBe(401);
    expect((await call('POST', '/api/auth/two-step/disable', { cookie: c, body: { code: on.recoveryCodes[1] } })).statusCode).toBe(200);
    expect((await call('GET', '/api/auth/me', { cookie: c })).json()).toMatchObject({ user: { twoStep: false } });
    expect((await call('POST', '/api/auth/signin', { body: { email: 'tia@tau.test', password: 'a long enough password' } })).json()).toEqual({ ok: true });
  });

  it('signing out ends the session', async () => {
    const c = await account('leaving@shop.test');
    await call('POST', '/api/auth/signout', { cookie: c });
    expect((await call('GET', '/api/auth/me', { cookie: c })).statusCode).toBe(401);
  });
});

describe('every route needs a sign-in', () => {
  it('each registered /api and /artifacts route answers 401 without one, except the public ones', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    const open: string[] = [];
    for (const r of routes) {
      if (!r.url.startsWith('/api/') && !r.url.startsWith('/artifacts/')) continue;
      if (r.method === 'HEAD') continue;
      if (PUBLIC_ROUTES.has(r.url)) continue;
      const url = r.url.replace(/:sid|:id|:loginId|:userId/g, id).replace('*', `scans/${id}/pages/0.jpg`);
      const res = await call(r.method, url, { body: {} });
      if (res.statusCode !== 401) open.push(`${r.method} ${r.url} → ${res.statusCode}`);
    }
    expect(open).toEqual([]);
    expect(routes.length).toBeGreaterThan(60);
    // The router decodes the address before matching it: an encoded path is the same route, so it
    // needs the same sign-in.
    for (const [method, url] of [['GET', '/%61pi/projects'], ['POST', '/%61pi/sites/login-check'], ['GET', '/api/%70rojects']]) {
      expect(`${method} ${url} → ${(await call(method!, url!, { body: {} })).statusCode}`).toBe(`${method} ${url} → 401`);
    }
  });
});

describe('each organization sees only its own', () => {
  it('a site, its scan, a finding and a screenshot of one organization are not found by another', async () => {
    const a = await account('alice@alpha.test');
    const b = await account('bob@beta.test');
    const site = (await call('POST', '/api/sites', { cookie: a, body: { target: 'https://shop.alpha.test/' } })).json() as { id: string };
    const scan = (await call('POST', '/api/scans', { cookie: a, body: { target: 'https://shop.alpha.test/' } })).json() as { scanId: string };
    const [finding] = await db
      .insert(schema.findings)
      .values({ scanId: scan.scanId, fingerprint: 'fp', ruleId: 'x', type: 'bug', title: 'A bug', url: 'https://shop.alpha.test/', category: 'functional', severity: 'S3', confidence: 'high', oracle: 'purpose', env: {}, steps: [], expected: 'x', actual: 'y', reproductions: 2, fixHint: 'z' })
      .returning({ id: schema.findings.id });

    // Alice sees all of it.
    expect((await call('GET', `/api/scans/${scan.scanId}`, { cookie: a })).statusCode).toBe(200);
    expect(((await call('GET', '/api/projects', { cookie: a })).json() as { id: string }[]).map((p) => p.id)).toContain(site.id);

    // Bob: none of it — and "not found", never "forbidden", so ids cannot even be confirmed.
    expect(((await call('GET', '/api/projects', { cookie: b })).json() as { id: string }[]).map((p) => p.id)).not.toContain(site.id);
    expect(((await call('GET', '/api/scans', { cookie: b })).json() as { id: string }[]).map((s) => s.id)).not.toContain(scan.scanId);
    for (const [method, url, body] of [
      ['GET', `/api/scans/${scan.scanId}`],
      ['GET', `/api/scans/${scan.scanId}/report`],
      ['GET', `/api/scans/${scan.scanId}/export.json`],
      ['POST', `/api/scans/${scan.scanId}/share`, {}],
      ['POST', `/api/scans/${scan.scanId}/stop`, {}],
      ['GET', `/api/projects/${site.id}/logins`],
      ['GET', `/api/projects/${site.id}/verification`],
      ['GET', `/api/projects/${site.id}/access`],
      ['GET', `/api/projects/${site.id}/tracker`],
      ['GET', `/api/projects/${site.id}/ticket-trigger`],
      ['PUT', `/api/projects/${site.id}/ticket-trigger`, { label: 'x' }],
      ['POST', `/api/projects/${site.id}/ticket-trigger/secret`, {}],
      ['GET', `/api/projects/${site.id}/flows`],
      ['PATCH', `/api/findings/${finding!.id}`, { customerStatus: 'disputed' }],
      ['GET', `/api/findings/${finding!.id}/fix-prompt`],
      ['GET', `/artifacts/scans/${scan.scanId}/pages/0.jpg`],
    ] as [string, string, unknown?][]) {
      const res = await call(method, url, { cookie: b, ...(body !== undefined ? { body } : {}) });
      expect(`${method} ${url} → ${res.statusCode}`).toBe(`${method} ${url} → 404`);
    }
    // Proov's experience is shared as counts; the issue's name is Alice's text, so only she sees it.
    await db.insert(schema.issuePatterns).values({ ruleId: 'x', category: 'functional', severity: 'S3', sitesSeen: 3, occurrences: 7 });
    expect((await call('GET', '/api/patterns', { cookie: a })).json()).toEqual([expect.objectContaining({ ruleId: 'x', title: 'A bug', sitesSeen: 3 })]);
    expect((await call('GET', '/api/patterns', { cookie: b })).json()).toEqual([]);
    // Bob testing the same site gets his own copy of it.
    const bobs = (await call('POST', '/api/sites', { cookie: b, body: { target: 'https://shop.alpha.test/' } })).json() as { id: string };
    expect(bobs.id).not.toBe(site.id);
    // And the finding Bob could not reach is unchanged.
    const [f] = await db.select({ status: schema.findings.customerStatus }).from(schema.findings).where(eq(schema.findings.id, finding!.id));
    expect(f!.status).toBe('open');
  });

  it('a test phone is saved only when it can be told from other text, and is never shown back', async () => {
    const p = await account('pat@phone.test');
    const site = (await call('POST', '/api/sites', { cookie: p, body: { target: 'https://shop.phone.test/' } })).json() as { id: string };
    const url = `/api/projects/${site.id}/access/test-phone`;
    for (const phone of ['', 'call me', '0000012', '12345', '1234567890123456']) {
      expect((await call('PUT', url, { cookie: p, body: { phone } })).statusCode, phone).toBe(400);
    }
    expect((await call('PUT', url, { cookie: p, body: { phone: '+966 50 000-0012' } })).statusCode).toBe(200);
    const access = await call('GET', `/api/projects/${site.id}/access`, { cookie: p });
    expect(access.json()).toMatchObject({ testPhone: true });
    expect(access.body).not.toContain('500000012');
    expect((await call('DELETE', url, { cookie: p })).statusCode).toBe(200);
    expect((await call('GET', `/api/projects/${site.id}/access`, { cookie: p })).json()).toMatchObject({ testPhone: false });
  });

  it('a change from another website is refused, and a viewer can look but not change', async () => {
    const c = await account('carol@gamma.test');
    const cross = await call('POST', '/api/sites', { cookie: c, origin: 'https://evil.example', body: { target: 'https://shop.gamma.test/' } });
    expect(cross.statusCode).toBe(403);
    expect((await call('POST', '/api/sites', { cookie: c, origin: 'http://proov.test', body: { target: 'https://shop.gamma.test/' } })).statusCode).toBe(200);

    const v = await account('victor@gamma.test');
    const [vUser] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, 'victor@gamma.test'));
    await db.update(schema.memberships).set({ role: 'viewer' }).where(eq(schema.memberships.userId, vUser!.id));
    expect((await call('GET', '/api/projects', { cookie: v })).statusCode).toBe(200);
    expect((await call('POST', '/api/sites', { cookie: v, body: { target: 'https://x.test/' } })).statusCode).toBe(403);
  });
});

describe('the place a scan chose by itself', () => {
  it('comes with the site, to be asked about, until its login names a place', async () => {
    const c = await account('pia@places.test');
    const site = (await call('POST', '/api/sites', { cookie: c, body: { target: 'https://app.places.test/' } })).json() as { id: string };
    const login = { role: 'owner', loginUrl: 'https://app.places.test/login', username: 'qa@places.test', password: 'a test password' };
    expect((await call('POST', `/api/projects/${site.id}/logins`, { cookie: c, body: login })).statusCode).toBe(200);
    const scan = (await call('POST', '/api/scans', { cookie: c, body: { target: 'https://app.places.test/' } })).json() as { scanId: string };
    const held = async () => ((await call('GET', '/api/projects', { cookie: c })).json() as { id: string; heldPlace: unknown }[]).find((p) => p.id === site.id)?.heldPlace;
    expect(await held()).toBeNull();
    await db
      .update(schema.scans)
      .set({ status: 'done', finishedAt: new Date(), coverage: { heldWrites: { role: 'owner', chose: 'Plan Test Garage', why: 'self-chosen' } } })
      .where(eq(schema.scans.id, scan.scanId));
    expect(await held()).toEqual({ role: 'owner', chose: 'Plan Test Garage' });
    // Named, it is no longer asked about; the password is kept.
    const { password: _kept, ...named } = login;
    expect((await call('POST', `/api/projects/${site.id}/logins`, { cookie: c, body: { ...named, entryChoice: 'Plan Test Garage' } })).statusCode).toBe(200);
    expect(await held()).toBeNull();
  });
});

describe('what a running scan asks the person who started it', () => {
  it('is asked only on a scan started from the dashboard, kept with its answers, and an organization named goes on the login', async () => {
    const c = await account('quinn@questions.test');
    const site = (await call('POST', '/api/sites', { cookie: c, body: { target: 'https://app.questions.test/' } })).json() as { id: string };
    const login = { role: 'owner', loginUrl: 'https://app.questions.test/login', username: 'qa@questions.test', password: 'a test password' };
    expect((await call('POST', `/api/projects/${site.id}/logins`, { cookie: c, body: login })).statusCode).toBe(200);
    const scan = (await call('POST', '/api/scans', { cookie: c, body: { target: 'https://app.questions.test/' } })).json() as { scanId: string };
    const options = async (id: string) => (await db.select({ o: schema.scans.options }).from(schema.scans).where(eq(schema.scans.id, id)))[0]!.o;
    expect(await options(scan.scanId)).toMatchObject({ ask: true });
    // A key's scan (CI, an agent) has nobody watching to answer.
    const key = ((await call('POST', '/api/keys', { cookie: c, body: { name: 'CI' } })).json() as { key: string }).key;
    const byKey = (await call('POST', '/api/scans', { key, body: { target: 'https://app.questions.test/' } })).json() as { scanId: string };
    expect(await options(byKey.scanId)).not.toHaveProperty('ask');

    const asked: ScanQuestion[] = [
      { id: 'place', kind: 'place', role: 'owner', ask: 'As "owner", which organization should Proov create its test records in?', why: '', options: ['Plan Test Garage'], for: [] },
      { id: 'q1', ask: 'Which service should a test invoice use?', why: '', options: ['Oil change', 'Brake check'], for: [2] },
    ];
    await db.update(schema.scans).set({ status: 'running', questions: asked }).where(eq(schema.scans.id, scan.scanId));
    const answer = (body: unknown, cookie = c) => call('POST', `/api/scans/${scan.scanId}/answers`, { cookie, body });
    expect((await answer({})).statusCode).toBe(400);
    expect((await answer({ answers: [{ id: 'q1', answer: 'my password is hunter2' }] })).statusCode).toBe(400);
    // Another organization's member cannot see the scan, so cannot answer it.
    expect((await answer({ answers: [{ id: 'q1', answer: 'Oil change' }] }, await account('olga@other-org.test'))).statusCode).toBe(404);

    const first = (await answer({ answers: [{ id: 'q1', answer: '  Oil   change ' }] })).json() as { questions: ScanQuestion[] };
    expect(first.questions.find((q) => q.id === 'q1')).toMatchObject({ answer: 'Oil change' });
    expect(first.questions.find((q) => q.id === 'place')?.answer).toBeUndefined();
    const logins = async () => (await call('GET', `/api/projects/${site.id}/logins`, { cookie: c })).json() as { logins: { role: string; entryChoice: string | null }[] };
    expect((await logins()).logins[0]!.entryChoice).toBeNull();

    // Two answers sent at once: both stay.
    await db.update(schema.scans).set({ questions: [...asked, { id: 'q2', ask: 'Which vehicle should a test appointment use?', why: '', options: [], for: [3] }] }).where(eq(schema.scans.id, scan.scanId));
    await Promise.all([answer({ answers: [{ id: 'place', answer: 'Plan Test Garage' }] }), answer({ answers: [{ id: 'q2', answer: 'The white van' }] })]);
    const kept = (await db.select({ q: schema.scans.questions }).from(schema.scans).where(eq(schema.scans.id, scan.scanId)))[0]!.q!;
    expect(Object.fromEntries(kept.map((q) => [q.id, q.answer]))).toEqual({ place: 'Plan Test Garage', q1: undefined, q2: 'The white van' });
    expect((await logins()).logins[0]!.entryChoice).toBe('Plan Test Garage');
    const audit = await db.select({ action: schema.auditLog.action, meta: schema.auditLog.meta }).from(schema.auditLog).where(eq(schema.auditLog.target, site.id));
    expect(audit.filter((a) => a.action === 'login.place').map((a) => a.meta)).toEqual([{ role: 'owner', scanId: scan.scanId }]);

    // Finished, it takes no answer.
    await db.update(schema.scans).set({ status: 'done', finishedAt: new Date() }).where(eq(schema.scans.id, scan.scanId));
    expect((await answer({ skip: true })).statusCode).toBe(409);
  });
});

describe('a ticket that reaches "ready to test" starts a change test', () => {
  /** The tracker calling its webhook: a GitHub issue event. */
  const hook = (path: string, payload: unknown, event = 'issues') =>
    app.inject({ method: 'POST', url: path, remoteAddress: '10.9.9.9', headers: { 'content-type': 'application/json', 'x-github-event': event }, payload: payload as object });
  const labeled = (n: number, label: string, repo = 'acme/shop') => ({ action: 'labeled', label: { name: label }, issue: { number: n }, repository: { full_name: repo } });

  it('is set up per site with its connected tracker, and the webhook address is shown once', async () => {
    const t = await account('tess@tickets.test');
    const site = (await call('POST', '/api/sites', { cookie: t, body: { target: 'https://shop.tickets.test/' } })).json() as { id: string };
    const url = `/api/projects/${site.id}/ticket-trigger`;
    expect((await call('GET', url, { cookie: t })).json()).toEqual({ trigger: null });
    expect((await call('PUT', url, { cookie: t, body: { label: 'ready-for-qa' } })).json()).toEqual({ error: 'connect an issue tracker for this site first (Sites → Issue tracker)' });

    await saveTracker(db, ctx.vaultKey, site.id, 'github', 'GitHub · acme/shop', { kind: 'github', token: 'x'.repeat(30), repo: 'acme/shop' });
    expect((await call('PUT', url, { cookie: t, body: { status: 'Ready for QA' } })).statusCode).toBe(400);
    expect((await call('PUT', url, { cookie: t, body: { label: 'ready-for-qa', testUrl: 'ftp://shop.tickets.test/' } })).statusCode).toBe(400);
    const saved = (await call('PUT', url, { cookie: t, body: { label: 'ready-for-qa' } })).json() as { trigger: { testUrl: string; commentBack: boolean }; hookUrl: string };
    expect(saved.trigger).toMatchObject({ testUrl: 'https://shop.tickets.test/', commentBack: true, envType: 'production', enabled: true });
    expect(saved.hookUrl).toMatch(new RegExp(`^http://proov\\.test/api/hooks/tickets/${site.id}/[\\w-]{40,}$`));
    // Saved again: the same address keeps working and is not shown again; reading never shows it.
    expect((await call('PUT', url, { cookie: t, body: { testUrl: 'https://staging.tickets.test/' } })).json()).toEqual({ trigger: expect.objectContaining({ label: 'ready-for-qa', testUrl: 'https://staging.tickets.test/' }) });
    const read = await call('GET', url, { cookie: t });
    expect(read.body).not.toContain(saved.hookUrl.split('/').pop()!);
    expect(read.json()).toEqual({ trigger: { enabled: true, status: null, label: 'ready-for-qa', testUrl: 'https://staging.tickets.test/', envType: 'production', commentBack: true, pullRequests: false } });
  });

  it('the webhook tests only the connected repository’s ticket that got the label, once at a time', async () => {
    const t = await account('tom@tickets2.test');
    const site = (await call('POST', '/api/sites', { cookie: t, body: { target: 'https://shop.tickets2.test/' } })).json() as { id: string };
    await saveTracker(db, ctx.vaultKey, site.id, 'github', 'GitHub · acme/shop', { kind: 'github', token: 'x'.repeat(30), repo: 'acme/shop' });
    const url = `/api/projects/${site.id}/ticket-trigger`;
    const path = new URL(((await call('PUT', url, { cookie: t, body: { label: 'ready-for-qa' } })).json() as { hookUrl: string }).hookUrl).pathname;

    // A wrong secret, or another site's id with this secret: "not found", nothing else said.
    expect((await hook(`/api/hooks/tickets/${site.id}/wrong`, labeled(45, 'ready-for-qa'))).statusCode).toBe(404);
    expect((await hook(path.replace(site.id, '00000000-0000-4000-8000-000000000000'), labeled(45, 'ready-for-qa'))).statusCode).toBe(404);
    // GitHub's ping, another repository's issue, another label: nothing starts.
    expect((await hook(path, { zen: 'hi' }, 'ping')).json()).toEqual({ ignored: 'not a ticket event' });
    expect((await hook(path, labeled(45, 'ready-for-qa', 'someone/else'))).json()).toEqual({ ignored: 'the ticket is not in the connected tracker' });
    expect((await hook(path, labeled(45, 'bug'))).json()).toEqual({ ignored: 'the ticket did not reach the status or label' });

    const started = await hook(path, labeled(45, 'Ready-For-QA'));
    expect(started.statusCode).toBe(202);
    const { scanId } = started.json() as { scanId: string };
    const [scan] = await db.select({ target: schema.scans.target, options: schema.scans.options }).from(schema.scans).where(eq(schema.scans.id, scanId));
    expect(scan).toMatchObject({ target: 'https://shop.tickets2.test/', options: { change: { refTexts: ['#45'], trackerProjectId: site.id, reportTo: '#45' } } });
    // The tracker sends it again (or the label is put back): the same ticket is not tested twice at once.
    expect((await hook(path, labeled(45, 'ready-for-qa'))).json()).toEqual({ ignored: '#45 is already being tested' });

    // A new address: the old one stops.
    const fresh = new URL(((await call('POST', `${url}/secret`, { cookie: t, body: {} })).json() as { hookUrl: string }).hookUrl).pathname;
    expect((await hook(path, labeled(46, 'ready-for-qa'))).statusCode).toBe(404);
    // Results not posted back when the team said so; a stopped setting starts nothing.
    await call('PUT', url, { cookie: t, body: { commentBack: false } });
    const quiet = (await hook(fresh, labeled(46, 'ready-for-qa'))).json() as { scanId: string };
    const [q] = await db.select({ options: schema.scans.options }).from(schema.scans).where(eq(schema.scans.id, quiet.scanId));
    expect(q!.options).toEqual({ change: { refTexts: ['#46'], trackerProjectId: site.id } });
    await call('PUT', url, { cookie: t, body: { enabled: false } });
    expect((await hook(fresh, labeled(47, 'ready-for-qa'))).statusCode).toBe(404);
    expect((await call('DELETE', url, { cookie: t })).json()).toEqual({ ok: true });
    expect((await call('GET', url, { cookie: t })).json()).toEqual({ trigger: null });
  });

  it('a pull request starts a test when the team turned that on: once per commit, and never a draft', async () => {
    const t = await account('petra@tickets.test');
    const site = (await call('POST', '/api/sites', { cookie: t, body: { target: 'https://shop.pulls.test/' } })).json() as { id: string };
    const url = `/api/projects/${site.id}/ticket-trigger`;
    await saveTracker(db, ctx.vaultKey, site.id, 'github', 'GitHub · acme/shop', { kind: 'github', token: 'x'.repeat(30), repo: 'acme/shop' });
    expect((await call('PUT', url, { cookie: t, body: {} })).json()).toEqual({ error: 'name the label that means "ready to test", or test pull requests' });
    const saved = (await call('PUT', url, { cookie: t, body: { pullRequests: true, testUrl: 'https://staging.pulls.test/' } })).json() as { hookUrl: string; trigger: { pullRequests: boolean } };
    expect(saved.trigger.pullRequests).toBe(true);
    const path = new URL(saved.hookUrl).pathname;
    const pr = (action: string, n: number, sha: string, draft = false, repo = 'acme/shop', from = repo) => ({ action, number: n, pull_request: { number: n, draft, head: { sha, repo: { full_name: from } } }, repository: { full_name: repo } });

    expect((await hook(path, pr('opened', 7, 'aaa', true), 'pull_request')).json()).toEqual({ ignored: 'the ticket did not reach the status or label' });
    expect((await hook(path, pr('opened', 7, 'aaa', false, 'someone/else'), 'pull_request')).json()).toEqual({ ignored: 'the ticket is not in the connected tracker' });
    expect((await hook(path, pr('opened', 7, 'aaa', false, 'acme/shop', 'stranger/shop'), 'pull_request')).json()).toEqual({ ignored: 'the ticket did not reach the status or label' });
    const started = await hook(path, pr('opened', 7, 'aaa'), 'pull_request');
    expect(started.statusCode).toBe(202);
    const [scan] = await db.select({ target: schema.scans.target, options: schema.scans.options }).from(schema.scans).where(eq(schema.scans.id, (started.json() as { scanId: string }).scanId));
    expect(scan).toMatchObject({ target: 'https://staging.pulls.test/', options: { change: { refTexts: ['#7', 'aaa'], trackerProjectId: site.id, reportTo: '#7' } } });
    // The same commit again is not a new test; a new commit is.
    expect((await hook(path, pr('opened', 7, 'aaa'), 'pull_request')).json()).toEqual({ ignored: '#7 is already being tested' });
    expect((await hook(path, pr('synchronize', 7, 'bbb'), 'pull_request')).statusCode).toBe(202);
    // However long ago: a commit is tested once.
    await db.update(schema.scans).set({ status: 'done', createdAt: new Date(Date.now() - 3 * 3600_000) }).where(eq(schema.scans.id, (started.json() as { scanId: string }).scanId));
    expect((await hook(path, pr('reopened', 7, 'aaa'), 'pull_request')).json()).toEqual({ ignored: '#7 is already being tested' });
    expect((await hook(path, pr('edited', 7, 'ccc'), 'pull_request')).json()).toEqual({ ignored: 'the ticket did not reach the status or label' });
  });
});

describe('"Not a bug" teaches the kind of site', () => {
  it('a judgement is counted per platform and profile of the scan, and moves when it changes', async () => {
    const a = await account('ada@lessons.test');
    const scan = (await call('POST', '/api/scans', { cookie: a, body: { target: 'https://shop.lessons.test/' } })).json() as { scanId: string };
    await db.update(schema.scans).set({ profile: { platform: 'Shopify', primary: 'P3' } }).where(eq(schema.scans.id, scan.scanId));
    const [finding] = await db
      .insert(schema.findings)
      .values({ scanId: scan.scanId, fingerprint: 'fp-lesson', ruleId: 'lesson-rule', type: 'bug', title: 'A bug', url: 'https://shop.lessons.test/', category: 'functional', severity: 'S3', confidence: 'high', oracle: 'purpose', env: {}, steps: [], expected: 'x', actual: 'y', reproductions: 2, fixHint: 'z' })
      .returning({ id: schema.findings.id });
    const S = schema.ruleContextStats;
    const counts = async () =>
      (await db.select({ context: S.context, approved: S.approved, rejected: S.rejected }).from(S).where(eq(S.ruleId, 'lesson-rule'))).sort((x, y) => x.context.localeCompare(y.context));

    expect((await call('PATCH', `/api/findings/${finding!.id}`, { cookie: a, body: { customerStatus: 'disputed' } })).statusCode).toBe(200);
    expect(await counts()).toEqual([
      { context: 'platform:shopify', approved: 0, rejected: 1 },
      { context: 'profile:P3', approved: 0, rejected: 1 },
    ]);
    // Changed to "won't fix" (a real bug): the one count moves sides; reopened, it is gone.
    await call('PATCH', `/api/findings/${finding!.id}`, { cookie: a, body: { customerStatus: 'wont-fix' } });
    expect((await counts()).map((c) => [c.approved, c.rejected])).toEqual([
      [1, 0],
      [1, 0],
    ]);
    await call('PATCH', `/api/findings/${finding!.id}`, { cookie: a, body: { customerStatus: 'open' } });
    expect((await counts()).map((c) => [c.approved, c.rejected])).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });
});

describe('"Proov missed this"', () => {
  it("a team reports a bug a scan did not find; it is theirs alone, and checked before it is kept", async () => {
    const a = await account('ana@missed.test');
    const scan = (await call('POST', '/api/scans', { cookie: a, body: { target: 'https://shop.missed.test/' } })).json() as { scanId: string };
    const ok = await call('POST', `/api/scans/${scan.scanId}/missed`, { cookie: a, origin: 'http://proov.test', body: { description: 'The search on Customers finds nothing with capital letters.', pageUrl: 'https://shop.missed.test/customers' } });
    expect(ok.statusCode).toBe(200);
    const list = (await call('GET', '/api/missed', { cookie: a })).json() as { id: string; description: string; pageUrl: string; site: string }[];
    expect(list).toEqual([expect.objectContaining({ description: 'The search on Customers finds nothing with capital letters.', pageUrl: 'https://shop.missed.test/customers', site: 'https://shop.missed.test/' })]);

    for (const [body, error] of [
      [{ description: 'bad' }, 'describe what was wrong in a sentence or two'],
      [{ description: 'x'.repeat(2001) }, 'keep it under 2000 characters'],
      [{ description: 'A real problem here.', pageUrl: 'javascript:alert(1)' }, 'the page must be a web address (http or https)'],
    ] as const) {
      const res = await call('POST', `/api/scans/${scan.scanId}/missed`, { cookie: a, origin: 'http://proov.test', body });
      expect([res.statusCode, (res.json() as { error: string }).error]).toEqual([400, error]);
    }

    // Another organization: cannot report on this scan, see the report, or delete it.
    const b = await account('bilal@other-missed.test');
    expect((await call('POST', `/api/scans/${scan.scanId}/missed`, { cookie: b, origin: 'http://proov.test', body: { description: 'Trying from outside.' } })).statusCode).toBe(404);
    expect((await call('GET', '/api/missed', { cookie: b })).json()).toEqual([]);
    expect((await call('DELETE', `/api/missed/${list[0]!.id}`, { cookie: b, origin: 'http://proov.test' })).statusCode).toBe(404);
    expect((await call('DELETE', `/api/missed/${list[0]!.id}`, { cookie: a, origin: 'http://proov.test' })).statusCode).toBe(200);
    expect((await call('GET', '/api/missed', { cookie: a })).json()).toEqual([]);
  });
});

describe('lessons Proov learned', () => {
  it('only a founder reads the lessons and settles the unsure ones', async () => {
    const lesson = (title: string) => ({ title, area: 'forms', severity: 'S2', symptom: `${title} happens`, catch: `check ${title}`, proov: 'no' });
    const L = schema.learnedLessons;
    await db.delete(L);
    await db.insert(L).values([
      { id: 'kept-lesson', lesson: lesson('Kept lesson'), simhash: '1', exactKey: 'a', status: 'accepted', seen: 3 },
      { id: 'unsure-lesson', lesson: lesson('Unsure lesson'), simhash: '2', exactKey: 'b', status: 'pending' },
      { id: 'dropped-lesson', lesson: lesson('Dropped lesson'), simhash: '3', exactKey: 'c', status: 'rejected' },
    ]);
    type Listed = { lessons: { id: string; status: string; title: string; how: string; seen: number }[] };

    // A customer, even an owner of their own organization, neither reads the lessons nor settles one for everyone.
    const customer = await account('casey@lessons-customer.test');
    expect((await call('GET', '/api/auth/me', { cookie: customer })).json()).toMatchObject({ founder: false });
    expect((await call('GET', '/api/lessons', { cookie: customer })).statusCode).toBe(403);
    const refused = await call('POST', '/api/lessons/unsure-lesson', { cookie: customer, origin: 'http://proov.test', body: { status: 'accepted' } });
    expect(refused.statusCode).toBe(403);
    expect((await db.select({ status: L.status }).from(L).where(eq(L.id, 'unsure-lesson')))[0]!.status).toBe('pending');

    const founder = await account('founder@lessons.test');
    expect((await call('GET', '/api/auth/me', { cookie: founder })).json()).toMatchObject({ founder: true });
    const asFounder = (await call('GET', '/api/lessons', { cookie: founder })).json() as Listed;
    expect(asFounder.lessons.map((l) => l.id).sort()).toEqual(['kept-lesson', 'unsure-lesson']);
    expect(asFounder.lessons.find((l) => l.id === 'kept-lesson')).toMatchObject({ title: 'Kept lesson', how: 'check Kept lesson', seen: 3 });

    const settle = (id: string, body: unknown) => call('POST', `/api/lessons/${id}`, { cookie: founder, origin: 'http://proov.test', body });
    expect((await settle('unsure-lesson', { status: 'maybe' })).statusCode).toBe(400);
    expect((await settle('Bad Id!', { status: 'accepted' })).statusCode).toBe(400);
    expect((await settle('no-such-lesson', { status: 'accepted' })).statusCode).toBe(404);
    expect((await settle('unsure-lesson', { status: 'accepted' })).json()).toEqual({ ok: true });
    expect(((await call('GET', '/api/lessons', { cookie: founder })).json() as Listed).lessons.map((l) => l.status)).toEqual(['accepted', 'accepted']);
    const audit = await db.select({ action: schema.auditLog.action }).from(schema.auditLog).where(eq(schema.auditLog.target, 'unsure-lesson'));
    expect(audit.map((a) => a.action)).toEqual(['lesson.accepted']);
    await db.delete(L);
  });
});

describe('testing a change', () => {
  it('a scan takes a change (summary, ticket, pages, diff), checked; another site or a local file is refused', async () => {
    const a = await account('cara@change.test');
    const ok = await call('POST', '/api/scans', {
      cookie: a,
      body: { target: 'https://shop.change.test/', change: { summary: 'Invoices export as PDF', ticket: 'WEB-12', pages: ['/invoices'], files: [{ path: 'src/export.ts', additions: 3 }] } },
    });
    expect(ok.statusCode).toBe(200);
    const { scanId } = ok.json() as { scanId: string };
    const [row] = await db.select({ options: schema.scans.options }).from(schema.scans).where(eq(schema.scans.id, scanId));
    expect(row!.options?.['change']).toEqual({ summary: 'Invoices export as PDF', refTexts: ['WEB-12'], pages: ['https://shop.change.test/invoices'], files: [{ path: 'src/export.ts', additions: 3 }] });

    const other = await call('POST', '/api/scans', { cookie: a, body: { target: 'https://shop.change.test/', change: { pages: ['https://elsewhere.test/'] } } });
    expect([other.statusCode, (other.json() as { error: string }).error]).toEqual([400, 'every page must be an address on https://shop.change.test']);
    const empty = await call('POST', '/api/scans', { cookie: a, body: { target: 'https://shop.change.test/', change: {} } });
    expect(empty.statusCode).toBe(400);
    // The main journeys are on unless the request turns them off.
    const plain = (await call('POST', '/api/scans', { cookie: a, body: { target: 'https://shop.change.test/' } })).json() as { scanId: string };
    const off = (await call('POST', '/api/scans', { cookie: a, body: { target: 'https://shop.change.test/', journeys: false } })).json() as { scanId: string };
    const opts = async (id: string) => (await db.select({ options: schema.scans.options }).from(schema.scans).where(eq(schema.scans.id, id)))[0]!.options as Record<string, unknown>;
    expect((await opts(plain.scanId))['journeys']).toBeUndefined();
    expect((await opts(off.scanId))['journeys']).toBe(false);
    const file = await call('POST', '/api/scans', { cookie: a, body: { target: '/tmp/page.html', change: { summary: 'x' } } });
    expect([file.statusCode, (file.json() as { error: string }).error]).toEqual([400, 'a change can be tested on a website address only']);
  });
});

describe('remote MCP (AI app builders and cloud agents)', () => {
  const rpc = (key: string | undefined, body: unknown, extra: { cookie?: string; origin?: string } = {}) => call('POST', '/api/mcp', { ...(key ? { key } : {}), ...extra, body });

  it("speaks MCP with an API key, inside the key's organization", async () => {
    const m = await account('maya@mcp.test');
    const key = ((await call('POST', '/api/keys', { cookie: m, body: { name: 'Lovable' } })).json() as { key: string }).key;
    const scan = (await call('POST', '/api/scans', { cookie: m, body: { target: 'https://shop.mcp.test/' } })).json() as { scanId: string };

    const init = (await rpc(key, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })).json() as { result: { protocolVersion: string; serverInfo: { name: string } } };
    expect(init.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'proov' } });
    expect((await rpc(key, { jsonrpc: '2.0', method: 'notifications/initialized' })).statusCode).toBe(202);
    const tools = (await rpc(key, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json() as { result: { tools: { name: string }[] } };
    expect(tools.result.tools.map((t) => t.name)).toEqual(expect.arrayContaining(['start_scan', 'wait_for_scan', 'list_findings', 'get_fix_prompt']));

    // A tool call goes through the API with the same key: it sees this organization's scan…
    const mine = (await rpc(key, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_scans', arguments: {} } })).json() as { result: { content: { text: string }[] } };
    expect(mine.result.content[0]!.text).toContain(scan.scanId);
    // …and another organization's key does not.
    const other = await account('omar@other-mcp.test');
    const otherKey = ((await call('POST', '/api/keys', { cookie: other, body: { name: 'Replit' } })).json() as { key: string }).key;
    const theirs = (await rpc(otherKey, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_scan', arguments: { scanId: scan.scanId } } })).json() as { result: { isError?: boolean } };
    expect(theirs.result.isError).toBe(true);

    // A batch is answered as a batch.
    const both = (await rpc(key, [{ jsonrpc: '2.0', id: 5, method: 'ping' }, { jsonrpc: '2.0', id: 6, method: 'ping' }])).json() as { id: number }[];
    expect(both.map((a) => a.id)).toEqual([5, 6]);
  });

  it('refuses a browser session, a web page, nonsense, and has no event stream', async () => {
    const c = await account('carla@mcp2.test');
    const key = ((await call('POST', '/api/keys', { cookie: c, body: { name: 'v0' } })).json() as { key: string }).key;
    expect((await rpc(undefined, { jsonrpc: '2.0', id: 1, method: 'ping' }, { cookie: c, origin: 'http://proov.test' })).statusCode).toBe(403);
    expect((await rpc(key, { jsonrpc: '2.0', id: 1, method: 'ping' }, { origin: 'https://evil.example' })).statusCode).toBe(403);
    expect((await rpc(undefined, { jsonrpc: '2.0', id: 1, method: 'ping' })).statusCode).toBe(401);
    expect((await rpc(key, { hello: 'world' })).statusCode).toBe(400);
    const get = await call('GET', '/api/mcp', { key });
    expect([get.statusCode, get.headers['allow']]).toEqual([405, 'POST']);
  });
});

describe('API keys', () => {
  it('a key works like a member until it is revoked; it is shown once, and cannot manage keys', async () => {
    const d = await account('dana@delta.test');
    const made = await call('POST', '/api/keys', { cookie: d, body: { name: 'GitHub Actions' } });
    expect(made.statusCode).toBe(200);
    const { id, key } = made.json() as { id: string; key: string };
    expect(key).toMatch(/^proov_[\w-]{43}$/);

    // It reads and scans for its own organization, and the list never shows it again.
    expect((await call('GET', '/api/projects', { key })).statusCode).toBe(200);
    expect((await call('POST', '/api/sites', { key, body: { target: 'https://shop.delta.test/' } })).statusCode).toBe(200);
    const list = (await call('GET', '/api/keys', { cookie: d })).json() as Record<string, unknown>[];
    expect(list.map((k) => k['name'])).toEqual(['GitHub Actions']);
    expect(JSON.stringify(list)).not.toContain(key);
    expect(list[0]!['lastUsedAt']).toBeTruthy();

    // A key cannot make or revoke keys, a viewer cannot either, and another organization cannot see it.
    expect((await call('POST', '/api/keys', { key, body: { name: 'more' } })).statusCode).toBe(403);
    expect((await call('DELETE', `/api/keys/${id}`, { key })).statusCode).toBe(403);
    const v = await account('vic@delta.test');
    const [vUser] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, 'vic@delta.test'));
    const [dOrg] = await db.select({ orgId: schema.apiKeys.orgId }).from(schema.apiKeys).where(eq(schema.apiKeys.id, id));
    await db.update(schema.memberships).set({ orgId: dOrg!.orgId, role: 'viewer' }).where(eq(schema.memberships.userId, vUser!.id));
    await db.update(schema.sessions).set({ orgId: dOrg!.orgId }).where(eq(schema.sessions.userId, vUser!.id));
    expect((await call('GET', '/api/keys', { cookie: v })).statusCode).toBe(200);
    expect((await call('POST', '/api/keys', { cookie: v, body: { name: 'mine' } })).statusCode).toBe(403);
    const e = await account('erin@epsilon.test');
    expect((await call('GET', '/api/keys', { cookie: e })).json()).toEqual([]);
    expect((await call('DELETE', `/api/keys/${id}`, { cookie: e })).statusCode).toBe(404);

    // Revoked: refused at once, and a made-up key is refused the same way.
    expect((await call('DELETE', `/api/keys/${id}`, { cookie: d })).statusCode).toBe(200);
    expect((await call('GET', '/api/projects', { key })).statusCode).toBe(401);
    expect((await call('GET', '/api/projects', { key: `proov_${'x'.repeat(43)}` })).statusCode).toBe(401);
    expect((await call('DELETE', `/api/keys/${id}`, { cookie: d })).statusCode).toBe(404);
  });
});

describe('plans', () => {
  const orgOf = async (cookie: string) => ((await call('GET', '/api/auth/me', { cookie })).json() as { org: { id: string } }).org.id;
  const setScansUsed = (orgId: string, scans: number) =>
    db.insert(schema.orgUsage).values({ orgId, periodStart: periodStart(new Date()), scans }).onConflictDoUpdate({ target: [schema.orgUsage.orgId, schema.orgUsage.periodStart], set: { scans } });
  const scan = (cookie: string, body: Record<string, unknown> = {}) => call('POST', '/api/scans', { cookie, body: { target: 'https://shop.zeta.test/', ...body } });

  it('a scan over the plan is refused in plain words, the last one cannot be taken twice, and usage matches', async () => {
    const z = await account('zoe@zeta.test');
    const org = await orgOf(z);
    // More pages than the plan (the dashboard's Standard preset asks 40): brought down to it, and said.
    const tooBig = await scan(z, { maxPages: 100 });
    expect([tooBig.statusCode, tooBig.json().note]).toEqual([200, 'The Free plan tests up to 25 pages per scan, so this scan tests 25 of the 100 asked for.']);
    const [capped] = await db.select({ options: schema.scans.options }).from(schema.scans).where(eq(schema.scans.id, tooBig.json().scanId));
    expect(capped!.options).toMatchObject({ maxPages: 25 });
    await db.delete(schema.scans).where(eq(schema.scans.id, tooBig.json().scanId));
    // "This page": one page whatever else is asked.
    const one = await scan(z, { target: 'https://shop.zeta.test/account/settings', onlyPage: true, maxPages: 40 });
    const [only] = await db.select({ options: schema.scans.options, target: schema.scans.target }).from(schema.scans).where(eq(schema.scans.id, one.json().scanId));
    expect(only).toMatchObject({ target: 'https://shop.zeta.test/account/settings', options: { onlyPage: true, maxPages: 1 } });
    await db.delete(schema.scans).where(eq(schema.scans.id, one.json().scanId));

    await setScansUsed(org, 7);
    // Five at once with three left: exactly three start.
    const codes = (await Promise.all([1, 2, 3, 4, 5].map(() => scan(z)))).map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 200, 200, 402, 402]);
    const full = await scan(z);
    expect(full.json().error).toMatch(/^All 10 scans of this month on the Free plan are used — scans start again on \d{4}-\d{2}-01, or change plan\.$/);
    // The plans a customer can move to, cheapest first; Proov's own is never offered.
    expect(((await call('GET', '/api/plans', { cookie: z })).json() as { id: string }[]).map((p) => p.id)).toEqual(['free', 'monitor', 'pro', 'team']);
    const usage = (await call('GET', '/api/usage', { cookie: z })).json();
    expect(usage).toMatchObject({ plan: { id: 'free', scansPerMonth: 10 }, scans: 10, monitors: 0, aiUsd: 0 });
    const mine = await db.select({ id: schema.scans.id }).from(schema.scans).innerJoin(schema.projects, eq(schema.projects.id, schema.scans.projectId)).where(eq(schema.projects.orgId, org));
    expect(mine).toHaveLength(3);
    // A failed scan is never charged: it gives its scan back, once, however often it fails.
    await giveScanBack(db, mine[0]!.id);
    await giveScanBack(db, mine[0]!.id);
    expect((await call('GET', '/api/usage', { cookie: z })).json()).toMatchObject({ scans: 9 });
  });

  it('monitors count against the plan, and "run now" says when the month is used', async () => {
    const y = await account('yan@eta.test');
    const org = await orgOf(y);
    // A "This page" monitor keeps it: each run tests only that address.
    const first = await call('POST', '/api/monitors', { cookie: y, body: { target: 'https://shop.eta.test/app/board', notifyEmail: 'yan@eta.test', onlyPage: true, maxPages: 40 } });
    expect(first.statusCode).toBe(200);
    const [watch] = await db.select({ options: schema.monitors.options }).from(schema.monitors).where(eq(schema.monitors.id, first.json().id));
    expect(watch!.options).toMatchObject({ onlyPage: true, maxPages: 1 });
    const second = await call('POST', '/api/monitors', { cookie: y, body: { target: 'https://blog.eta.test/', notifyEmail: 'yan@eta.test' } });
    expect([second.statusCode, second.json().error]).toEqual([402, 'The Free plan keeps 1 monitor — delete one first, or change plan.']);
    // Five at once for the last place on another Free organization: exactly one is made.
    const x = await account('xia@eta2.test');
    const tries = await Promise.all([1, 2, 3, 4, 5].map((i) => call('POST', '/api/monitors', { cookie: x, body: { target: `https://s${i}.eta2.test/`, notifyEmail: 'xia@eta2.test' } })));
    expect(tries.map((r) => r.statusCode).sort()).toEqual([200, 402, 402, 402, 402]);
    await setScansUsed(org, 10);
    const run = await call('POST', `/api/monitors/${(first.json() as { id: string }).id}/run`, { cookie: y });
    expect([run.statusCode, run.json().error]).toEqual([402, expect.stringContaining('All 10 scans of this month')]);
  });

  it("Proov's own workspace has no limits", async () => {
    const signin = await call('POST', '/api/auth/signin', { body: { email: 'owner@shop.test', password: 'a long enough password' } });
    expect((await call('GET', '/api/auth/me', { cookie: cookieOf(signin) })).json()).toMatchObject({ org: { plan: 'internal' } });
    expect((await scan(cookieOf(signin), { maxPages: 400 })).statusCode).toBe(200);
  });

  it("the month's AI allowance stops model calls across scans, and owners hear at 80% once", async () => {
    const w = await account('wes@theta.test');
    const org = await orgOf(w);
    await db.update(schema.organizations).set({ plan: 'monitor' }).where(eq(schema.organizations.id, org)); // $9.80 of AI a month
    const allowance: Allowance = orgAllowance(db, org, { alerts });
    const costs = (usd: number): ModelClient => ({ complete: async () => ({ text: 'ok', model: 'm', cost: { inputTokens: 1, outputTokens: 1, usd } }) });
    const call1 = (usd: number, est = usd) => new AiGateway({ ledger: new BudgetLedger({ usd: 50 }), allowance, client: costs(usd) }).run({ tier: 'small', system: '', prompt: 'x', estimatedCost: { inputTokens: 1, outputTokens: 1, usd: est } });

    const before = mail.length;
    await call1(4, 5); // reserved 5, cost 4
    await call1(4); // 8 of 9.80: past 80%
    await call1(1); // 9: still fits
    expect(mail.slice(before).filter((m) => m.to === 'wes@theta.test').map((m) => m.subject)).toEqual(["Proov: 80% of this month's AI allowance is used"]);
    await expect(call1(1)).rejects.toBeInstanceOf(AllowanceExceededError);
    expect((await call('GET', '/api/usage', { cookie: w })).json()).toMatchObject({ plan: { id: 'monitor', aiUsdPerMonth: 9.8 }, aiUsd: 9 });
    // Two calls at once for the last of it: one goes through.
    const last = await Promise.allSettled([call1(0.5), call1(0.5)]);
    expect(last.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });
});

describe('team', () => {
  type TeamView = { members: { userId: string; email: string; role: string }[]; invites: { id: string; email: string }[] };

  it('an owner invites someone new; the link makes their account, once, and they work in the team', async () => {
    const o = await account('olga@iota.test');
    expect((await call('POST', '/api/team/invites', { cookie: o, body: { email: 'Mo@Iota.test', role: 'member' } })).statusCode).toBe(200);
    expect(mail.at(-1)).toMatchObject({ to: 'mo@iota.test', subject: 'Join iota.test on Proov' });
    const token = tokenSentTo('mo@iota.test');
    expect((await call('GET', `/api/auth/invite?token=${token}`)).json()).toEqual({ org: 'iota.test', email: 'mo@iota.test', role: 'member', account: false });
    const join = await call('POST', '/api/auth/join', { body: { token, password: 'mo has a long password' } });
    expect(join.statusCode).toBe(200);
    const mo = cookieOf(join);
    expect((await call('GET', '/api/auth/me', { cookie: mo })).json()).toMatchObject({ org: { name: 'iota.test' }, role: 'member', orgs: [{ name: 'iota.test', role: 'member' }] });
    expect((await call('POST', '/api/sites', { cookie: mo, body: { target: 'https://shop.iota.test/' } })).statusCode).toBe(200);
    // Once only, and a member does not manage the team.
    expect((await call('POST', '/api/auth/join', { body: { token, password: 'another long password' } })).statusCode).toBe(400);
    expect((await call('POST', '/api/team/invites', { cookie: mo, body: { email: 'x@iota.test', role: 'viewer' } })).json()).toEqual({ error: 'only an owner or admin manages the team' });
    // A cancelled invitation no longer opens.
    const extra = (await call('POST', '/api/team/invites', { cookie: o, body: { email: 'late@iota.test', role: 'viewer' } })).json() as { id: string };
    expect((await call('DELETE', `/api/team/invites/${extra.id}`, { cookie: o })).statusCode).toBe(200);
    expect((await call('GET', `/api/auth/invite?token=${tokenSentTo('late@iota.test')}`)).statusCode).toBe(404);
    const team = (await call('GET', '/api/team', { cookie: o })).json() as TeamView;
    expect(team.members.map((m) => [m.email, m.role])).toEqual([['olga@iota.test', 'owner'], ['mo@iota.test', 'member']]);
    expect(team.invites).toEqual([]);
  });

  it('admins manage everyone but owners; the team always keeps an owner; removal ends the session', async () => {
    const o = await account('pia@kappa.test');
    await call('POST', '/api/team/invites', { cookie: o, body: { email: 'al@kappa.test', role: 'admin' } });
    const al = cookieOf(await call('POST', '/api/auth/join', { body: { token: tokenSentTo('al@kappa.test'), password: 'al has a long password' } }));
    const team = (await call('GET', '/api/team', { cookie: o })).json() as TeamView;
    const id = (email: string) => team.members.find((m) => m.email === email)!.userId;

    expect((await call('POST', '/api/team/invites', { cookie: al, body: { email: 'boss@kappa.test', role: 'owner' } })).json()).toEqual({ error: 'only an owner can make someone an owner' });
    expect((await call('POST', '/api/team/invites', { cookie: al, body: { email: 'vi@kappa.test', role: 'viewer' } })).statusCode).toBe(200);
    const alsKey = ((await call('POST', '/api/keys', { cookie: al, body: { name: "Al's laptop" } })).json() as { key: string }).key;
    expect((await call('GET', '/api/projects', { key: alsKey })).statusCode).toBe(200);
    expect((await call('PATCH', `/api/team/members/${id('pia@kappa.test')}`, { cookie: al, body: { role: 'viewer' } })).json()).toEqual({ error: 'only an owner can change or remove an owner' });
    expect((await call('DELETE', `/api/team/members/${id('pia@kappa.test')}`, { cookie: al })).statusCode).toBe(403);
    // The only owner can neither step down nor leave.
    expect((await call('PATCH', `/api/team/members/${id('pia@kappa.test')}`, { cookie: o, body: { role: 'admin' } })).statusCode).toBe(409);
    expect((await call('POST', '/api/auth/leave', { cookie: o })).statusCode).toBe(409);
    // An API key cannot manage the team.
    const { key } = (await call('POST', '/api/keys', { cookie: o, body: { name: 'ci' } })).json() as { key: string };
    expect((await call('POST', '/api/team/invites', { key, body: { email: 'z@kappa.test', role: 'member' } })).statusCode).toBe(403);
    // Removed: their session here ends at once; signing in again gives them a workspace of their own.
    expect((await call('DELETE', `/api/team/members/${id('al@kappa.test')}`, { cookie: o })).statusCode).toBe(200);
    expect((await call('GET', '/api/projects', { cookie: al })).statusCode).toBe(401);
    // Nothing they made keeps working: their API key and the invitation they sent.
    expect((await call('GET', '/api/projects', { key: alsKey })).statusCode).toBe(401);
    expect((await call('GET', `/api/auth/invite?token=${tokenSentTo('vi@kappa.test')}`)).statusCode).toBe(404);
    const again = cookieOf(await call('POST', '/api/auth/signin', { body: { email: 'al@kappa.test', password: 'al has a long password' } }));
    const alMe = (await call('GET', '/api/auth/me', { cookie: again })).json() as { org: { id: string }; role: string };
    const piaMe = (await call('GET', '/api/auth/me', { cookie: o })).json() as { org: { id: string } };
    expect(alMe.org.id).not.toBe(piaMe.org.id);
    expect(alMe.role).toBe('owner');
  });

  it('someone with an account accepts with that address only, switches between teams, and a viewer can still leave', async () => {
    const o = await account('quin@lambda.test');
    const v = await account('val@mu.test');
    await call('POST', '/api/team/invites', { cookie: o, body: { email: 'val@mu.test', role: 'viewer' } });
    const token = tokenSentTo('val@mu.test');
    expect((await call('GET', `/api/auth/invite?token=${token}`)).json()).toMatchObject({ account: true });
    expect((await call('POST', '/api/auth/join', { body: { token, password: 'a long enough password' } })).statusCode).toBe(409);
    const other = await account('xen@nu.test');
    expect((await call('POST', '/api/auth/accept', { cookie: other, body: { token } })).json()).toEqual({ error: 'this invitation was sent to val@mu.test — sign in with that address to accept it' });
    expect((await call('POST', '/api/auth/accept', { cookie: v, body: { token } })).json()).toEqual({ ok: true, org: 'lambda.test' });

    const me = (await call('GET', '/api/auth/me', { cookie: v })).json() as { org: { name: string }; role: string; orgs: { id: string; name: string }[] };
    expect([me.org.name, me.role, me.orgs.map((x) => x.name)]).toEqual(['lambda.test', 'viewer', ['mu.test', 'lambda.test']]);
    expect((await call('POST', '/api/sites', { cookie: v, body: { target: 'https://x.lambda.test/' } })).statusCode).toBe(403);
    const [own, lambda] = [me.orgs[0]!.id, me.orgs[1]!.id];
    expect((await call('POST', '/api/auth/switch', { cookie: v, body: { orgId: own } })).statusCode).toBe(200);
    expect((await call('POST', '/api/sites', { cookie: v, body: { target: 'https://x.mu.test/' } })).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/switch', { cookie: other, body: { orgId: lambda } })).statusCode).toBe(404);

    // Back in the team as a viewer: leaving is the viewer's own change.
    await call('POST', '/api/auth/switch', { cookie: v, body: { orgId: lambda } });
    const left = await call('POST', '/api/auth/leave', { cookie: v });
    expect(left.statusCode).toBe(200);
    expect((await call('GET', '/api/auth/me', { cookie: cookieOf(left) })).json()).toMatchObject({ org: { name: 'mu.test' }, orgs: [{ name: 'mu.test' }] });
  });
});

describe('what may be scanned', () => {
  it('an http(s) address anywhere; a file on the scanning machine only in local development, and only a web page', () => {
    expect(cleanTarget('https://shop.test/')).toEqual({ target: 'https://shop.test/' });
    expect(cleanTarget('/etc/passwd')).toMatchObject({ error: expect.stringMatching(/starting with https/) });
    expect(cleanTarget('shop.test')).toMatchObject({ error: expect.stringMatching(/starting with https/) });
    expect(cleanTarget('/srv/site/index.html', { localFiles: true })).toEqual({ target: '/srv/site/index.html' });
    expect(cleanTarget('/proc/self/environ', { localFiles: true })).toMatchObject({ error: expect.stringMatching(/\.html or \.htm/) });
    expect(cleanTarget('javascript:alert(1)', { localFiles: true })).toMatchObject({ error: expect.any(String) });
  });
});

describe('proving a site is yours', () => {
  /** A site on this machine that `owner` added to Proov; `page` answers with the verification token Proov gave it. */
  async function ownSite(owner: string, page: (req: IncomingMessage, res: ServerResponse, token: string) => void) {
    let token = '';
    const server = createServer((req, res) => page(req, res, token));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const target = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const { id } = (await call('POST', '/api/sites', { cookie: owner, body: { target } })).json() as { id: string };
    token = ((await call('GET', `/api/projects/${id}/verification`, { cookie: owner })).json() as { token: string }).token;
    return { id, close: () => new Promise<void>((r) => server.close(() => r())) };
  }
  const tagPage = (res: ServerResponse, token: string) =>
    res.writeHead(200, { 'content-type': 'text/html' }).end(`<html><head><meta name="proov-verification" content="${token}"></head><body>Home</body></html>`);

  it('the home page may move within the site; a tag found on another site proves nothing', async () => {
    const owner = await account('owner@verify.test');
    let away = false;
    const site = await ownSite(owner, (req, res, token) => {
      if (req.url === '/') return res.writeHead(302, { location: away ? 'http://elsewhere.test/' : '/home' }).end();
      tagPage(res, token);
    });
    try {
      // Found through the move to /home, and then held back only because the site is not on HTTPS.
      expect((await call('POST', `/api/projects/${site.id}/verify`, { cookie: owner, body: { method: 'meta' } })).json()).toEqual({ ok: false, detail: 'verification found, but active testing requires HTTPS' });
      away = true;
      expect((await call('POST', `/api/projects/${site.id}/verify`, { cookie: owner, body: { method: 'meta' } })).json()).toMatchObject({ ok: false, detail: expect.stringMatching(/sends visitors to elsewhere\.test, another site/) });
    } finally {
      await site.close();
    }
  });

  it("looks for the tag and the file as ProovBot, the name ProovBot's page tells owners to allow", async () => {
    const owner = await account('owner@verify-ua.test');
    const agents: Record<string, string | undefined> = {};
    const site = await ownSite(owner, (req, res, token) => {
      agents[req.url ?? ''] = req.headers['user-agent'];
      if (req.url === '/.well-known/proov-verification.txt') return res.writeHead(200, { 'content-type': 'text/plain' }).end(token);
      tagPage(res, token);
    });
    try {
      for (const method of ['meta', 'file']) await call('POST', `/api/projects/${site.id}/verify`, { cookie: owner, body: { method } });
      expect(agents).toEqual({ '/': cfg.SCANNER_USER_AGENT, '/.well-known/proov-verification.txt': cfg.SCANNER_USER_AGENT });
    } finally {
      await site.close();
    }
  });
});

describe("ProovBot's page", () => {
  it("sends the dashboard's ProovBot link to ProovBot's page on Proov's website", async () => {
    const r = await call('GET', '/bot');
    expect(r.statusCode).toBe(302);
    expect(r.headers.location).toBe(new URL('/bot', cfg.SITE_URL).href);
  });
});

describe("what a site's app is for", () => {
  it("is the owner's to correct, never another organization's, and goes back to Proov's when cleared", async () => {
    const owner = await account('owner@brief.test');
    const other = await account('someone@elsewhere.test');
    const { id } = (await call('POST', '/api/sites', { cookie: owner, body: { target: 'https://clinic.brief.test/' } })).json() as { id: string };
    expect((await call('GET', `/api/projects/${id}/app-brief`, { cookie: owner })).json()).toEqual({ brief: null });
    expect((await call('PUT', `/api/projects/${id}/app-brief`, { cookie: owner, body: { purpose: 'short', kinds: ['crm'] } })).statusCode).toBe(400);
    const body = { purpose: 'A clinic team books patients and keeps visit notes', kinds: ['booking', 'crm', 'rocket'], things: ['patients', 'visits'], flows: ['book a visit'] };
    const saved = (await call('PUT', `/api/projects/${id}/app-brief`, { cookie: owner, body })).json() as { brief: { kinds: string[]; by: string } };
    expect(saved.brief).toMatchObject({ kinds: ['booking', 'crm'], by: 'owner' });
    expect((await call('GET', `/api/projects/${id}/app-brief`, { cookie: other })).statusCode).toBe(404);
    expect((await call('PUT', `/api/projects/${id}/app-brief`, { cookie: other, body })).statusCode).toBe(404);
    expect(((await call('GET', `/api/projects/${id}/app-brief`, { cookie: owner })).json() as { brief: { purpose: string } }).brief.purpose).toBe(body.purpose);
    expect((await call('DELETE', `/api/projects/${id}/app-brief`, { cookie: owner })).json()).toEqual({ ok: true });
    expect((await call('GET', `/api/projects/${id}/app-brief`, { cookie: owner })).json()).toEqual({ brief: null });
  });
});


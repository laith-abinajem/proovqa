// Accounts and isolation, through the real app (app.inject) on its own test database: sign-up,
// email verification, sign-in and its limit, password reset; every route behind a sign-in; and
// one organization never reading or changing another's site, scan, finding or file.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vaultKeyFrom } from '@proov/auth-kit';
import { loadConfig } from '@proov/config';
import { closeDb, createDb, schema } from '@proov/db';
import type { EmailMessage, Notifier } from '@proov/notify';
import { createStorage } from '@proov/storage';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, PUBLIC_ROUTES } from './app.js';
import type { ApiContext } from './context.js';
import { API_TEST_DB_URL } from './test-db.js';

const db = createDb(API_TEST_DB_URL);
const mail: EmailMessage[] = [];
const alerts: Notifier = { email: async (m) => void mail.push(m), slack: async () => {}, teams: async () => {} };
const cfg = { ...loadConfig(), PUBLIC_BASE_URL: 'http://proov.test', LOCAL_DEV_TRUST_TARGETS: true };
const ctx: ApiContext = {
  cfg,
  db,
  storage: createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-api-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } }),
  vaultKey: vaultKeyFrom(cfg.VAULT_KEY),
};
let app: FastifyInstance;
let routes: { method: string; url: string }[];
let close: () => Promise<void>;
let ip = 0;

/** A request from its own address (the per-address sign-in limit stays out of the way). */
const call = (method: string, url: string, o: { cookie?: string; key?: string; body?: unknown; origin?: string } = {}) =>
  app.inject({
    method: method as 'GET',
    url,
    remoteAddress: `10.0.${Math.floor(++ip / 250)}.${ip % 250}`,
    headers: { ...(o.cookie ? { cookie: o.cookie } : {}), ...(o.key ? { authorization: `Bearer ${o.key}` } : {}), ...(o.origin ? { origin: o.origin } : {}) },
    ...(o.body !== undefined ? { payload: o.body as object } : {}),
  });

const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers['set-cookie'] ?? '').split(';')[0]!;
const lastLink = (to: string) => /https?:\/\/\S+/.exec([...mail].reverse().find((m) => m.to === to)?.text ?? '')?.[0] ?? '';

/** Sign up, open the emailed link, and come back signed in. */
async function account(email: string, password = 'a long enough password'): Promise<string> {
  expect((await call('POST', '/api/auth/signup', { body: { email, password, company: email.split('@')[1] } })).json()).toEqual({ ok: true, next: 'verify' });
  const link = new URL(lastLink(email));
  const res = await call('GET', link.pathname + link.search);
  expect(res.statusCode).toBe(302);
  return cookieOf(res);
}

beforeAll(async () => {
  // A clean installation: no accounts, one workspace that already holds scans.
  await db.execute(sql`TRUNCATE users, organizations, sign_in_limits, issue_patterns CASCADE`);
  await db.insert(schema.organizations).values({ name: 'Local workspace' });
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
  });

  it('a new account must confirm its email first; the answer never says whether an address exists', async () => {
    await call('POST', '/api/auth/signup', { body: { email: 'new@shop.test', password: 'a long enough password' } });
    const res = await call('POST', '/api/auth/signin', { body: { email: 'new@shop.test', password: 'a long enough password' } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toContain('confirm your email');
    // Signing up again with a taken address: the same answer, and the owner gets an email.
    expect((await call('POST', '/api/auth/signup', { body: { email: 'owner@shop.test', password: 'another long password' } })).json()).toEqual({ ok: true, next: 'verify' });
    expect(mail.at(-1)).toMatchObject({ to: 'owner@shop.test', subject: 'You already have a Proov account' });
    // Wrong password and unknown address: one answer.
    const wrong = await call('POST', '/api/auth/signin', { body: { email: 'owner@shop.test', password: 'not the password' } });
    const unknown = await call('POST', '/api/auth/signin', { body: { email: 'nobody@shop.test', password: 'not the password' } });
    expect([wrong.statusCode, wrong.json()]).toEqual([401, { error: 'wrong email or password' }]);
    expect([unknown.statusCode, unknown.json()]).toEqual([401, { error: 'wrong email or password' }]);
    expect(await call('POST', '/api/auth/signup', { body: { email: 'short@shop.test', password: 'short' } }).then((r) => r.statusCode)).toBe(400);
  });

  it('five wrong passwords lock the address for 15 minutes, even with the right one; a new password lifts it', async () => {
    await account('locked@shop.test', 'the right password!');
    for (let i = 0; i < 5; i++) await call('POST', '/api/auth/signin', { body: { email: 'locked@shop.test', password: `wrong ${i}` } });
    const right = await call('POST', '/api/auth/signin', { body: { email: 'locked@shop.test', password: 'the right password!' } });
    expect(right.statusCode).toBe(429);
    expect(right.json().error).toMatch(/too many wrong passwords — try again in 1[45] minute\(s\)/);

    await call('POST', '/api/auth/forgot', { body: { email: 'locked@shop.test' } });
    const token = new URL(lastLink('locked@shop.test').replace('#/reset?', 'reset?')).searchParams.get('token')!;
    const reset = await call('POST', '/api/auth/reset', { body: { token, password: 'a brand new password' } });
    expect(reset.statusCode).toBe(200);
    expect((await call('GET', '/api/auth/me', { cookie: cookieOf(reset) })).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/signin', { body: { email: 'locked@shop.test', password: 'a brand new password' } })).statusCode).toBe(200);
    // The link works once.
    expect((await call('POST', '/api/auth/reset', { body: { token, password: 'yet another password' } })).statusCode).toBe(400);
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
      const url = r.url.replace(/:sid|:id|:loginId/g, id).replace('*', `scans/${id}/pages/0.jpg`);
      if (PUBLIC_ROUTES.some((re) => re.test(url))) continue;
      const res = await call(r.method, url, { body: {} });
      if (res.statusCode !== 401) open.push(`${r.method} ${r.url} → ${res.statusCode}`);
    }
    expect(open).toEqual([]);
    expect(routes.length).toBeGreaterThan(60);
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
      ['GET', `/api/projects/${site.id}/logins`],
      ['GET', `/api/projects/${site.id}/verification`],
      ['GET', `/api/projects/${site.id}/access`],
      ['GET', `/api/projects/${site.id}/tracker`],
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

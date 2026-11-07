// End to end: a protected site. Every request must carry the owner's firewall bypass header
// (else a Cloudflare-style "Attention Required" wall) and the staging password (HTTP basic auth),
// and its dashboard is only open to an account that signs in with Google — so Proov gets a pasted
// session. A second host plays a third-party script server: it must never receive the bypass
// secret or the staging password. Needs Postgres (proov_test) and Chromium — both in CI.

import { mkdtempSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vaultKeyFrom } from '@proov/auth-kit';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { saveLogin } from './logins.js';
import { createScan } from './project.js';
import { runScan, type LoginCoverage } from './scan.js';
import { BYPASS_HEADER, rotateBypass, setBasicAuth } from './site-access.js';
import { freshSite, TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const vaultKey = vaultKeyFrom('e2e-vault-key-0123456789abcdef0123');
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-access-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
const STAGING = { user: 'preview', pass: 'pr3view-Pass' };
const SESSIONS = new Set(['valid-google-session']);
let bypass = '';
/** Past the staging password, the site shows only a page asking for its own password. */
let locked = false;
let site: Server;
let thirdParty: Server;
let base = '';
let thirdBase = '';
const thirdPartySaw: Record<string, string | undefined>[] = [];
const wallHits: string[] = [];

const doc = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta name="description" content="Protected app"><script src="${thirdBase}/tracker.js"></script></head><body><main>${body}</main></body></html>`;

beforeAll(async () => {
  thirdParty = createServer((req: IncomingMessage, res) => {
    thirdPartySaw.push({ bypass: req.headers[BYPASS_HEADER] as string | undefined, authorization: req.headers.authorization });
    res.writeHead(200, { 'content-type': 'application/javascript' }).end('window.tracked = true;');
  });
  await new Promise<void>((r) => thirdParty.listen(0, 'localhost', r));
  thirdBase = `http://localhost:${(thirdParty.address() as AddressInfo).port}`;

  site = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const send = (status: number, html: string, headers: Record<string, string> = {}) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers }).end(html);
    // 1. The firewall: no bypass header, no entry.
    if (!bypass || req.headers[BYPASS_HEADER] !== bypass) {
      wallHits.push(url.pathname);
      return send(403, '<html><head><title>Attention Required! | Cloudflare</title></head><body>Sorry, you have been blocked</body></html>');
    }
    // 2. Staging password.
    if (req.headers.authorization !== `Basic ${Buffer.from(`${STAGING.user}:${STAGING.pass}`).toString('base64')}`) {
      return send(401, 'Staging', { 'www-authenticate': 'Basic realm="staging"' });
    }
    if (locked) return send(200, doc('Opening soon', '<h1>Opening soon</h1><form method="post" action="/unlock"><label>Password <input type="password" name="password"></label><button>Enter</button></form>'));
    const sess = /(?:^|;\s*)sess=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
    const signedIn = !!sess && SESSIONS.has(sess);
    const nav = '<nav><a href="/">Home</a> <a href="/about">About</a> <a href="/dashboard">Dashboard</a></nav>';
    switch (url.pathname) {
      case '/':
        return send(200, doc('Protected app', `${nav}<h1>Welcome</h1>`));
      case '/about':
        return send(200, doc('About', `${nav}<h1>About</h1>`));
      case '/auth/sso':
        return send(200, doc('Sign in', '<h1>Sign in</h1><a href="https://accounts.google.com/o/oauth2/auth">Continue with Google</a>'));
      case '/dashboard':
      case '/dashboard/reports':
      case '/dashboard/team':
        if (!signedIn) return res.writeHead(302, { location: '/auth/sso' }).end();
        return send(200, doc(url.pathname === '/dashboard' ? 'Dashboard' : url.pathname.slice(11), `${nav}<h1>${url.pathname}</h1><a href="/dashboard/reports">Reports</a> <a href="/dashboard/team">Team</a>`));
      default:
        return send(404, doc('Not found', '<h1>Not found</h1>'));
    }
  });
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  await freshSite(db, base);
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => site.close(() => r()));
  await new Promise<void>((r) => thirdParty.close(() => r()));
});

const run = (scanId: string) =>
  runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 8, maxFullPages: 2 }, vaultKey });

async function freshScan() {
  const scanId = await createScan(db, `${base}/`, { maxPages: 8, maxFullPages: 2, envType: 'production' });
  const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  await db.delete(schema.siteLogins).where(eq(schema.siteLogins.projectId, scan!.projectId));
  await db.delete(schema.siteAccess).where(eq(schema.siteAccess.projectId, scan!.projectId));
  return { scanId, projectId: scan!.projectId };
}

describe('protected sites (end to end)', () => {
  it('a firewall wall without the bypass header fails the scan with the way to fix it', async () => {
    bypass = 'not-set-up-yet';
    const { scanId } = await freshScan();
    const out = await run(scanId);
    expect(out.status).toBe('failed');
    expect(out.error).toContain('bot-protection');
    expect(out.error).toContain('Sites → Access');
  }, 120_000);

  it('a site password Proov does not have, or that is wrong, is a scan that could not run, not a site that is not ready', async () => {
    const { scanId, projectId } = await freshScan();
    bypass = (await rotateBypass(db, vaultKey, projectId)).value;
    const out = await run(scanId);
    expect(out).toMatchObject({ status: 'failed', verdict: null });
    expect(out.error).toMatch(/^Could not scan: the site asks for a username and password .*HTTP 401.*Sites → Access/);

    const again = await freshScan();
    bypass = (await rotateBypass(db, vaultKey, again.projectId)).value;
    await setBasicAuth(db, vaultKey, again.projectId, STAGING.user, 'not-the-password');
    expect((await run(again.scanId)).error).toMatch(/did not accept the staging password/);
  }, 240_000);

  it('a site that shows only a page asking for its password could not be scanned, and says how to let Proov past', async () => {
    const { scanId, projectId } = await freshScan();
    bypass = (await rotateBypass(db, vaultKey, projectId)).value;
    await setBasicAuth(db, vaultKey, projectId, STAGING.user, STAGING.pass);
    locked = true;
    try {
      const out = await run(scanId);
      expect(out.status).toBe('failed');
      expect(out.error).toMatch(/^Could not scan: the site shows only a page asking for a password/);
    } finally {
      locked = false;
    }
  }, 240_000);

  it('passes the firewall and the staging password, signs in with a pasted session, and keeps both secrets on the site', async () => {
    const { scanId, projectId } = await freshScan();
    bypass = (await rotateBypass(db, vaultKey, projectId)).value;
    await setBasicAuth(db, vaultKey, projectId, STAGING.user, STAGING.pass);
    await saveLogin(db, vaultKey, projectId, { role: 'google user', kind: 'session', loginUrl: `${base}/dashboard`, username: 'test@company.test (Google)', session: 'sess=valid-google-session', keepDays: 7 });
    wallHits.length = 0;
    thirdPartySaw.length = 0;

    const out = await run(scanId);
    expect(out.error).toBeUndefined();
    expect(out.status).toBe('done');
    expect(wallHits, 'requests that did not carry the bypass header').toEqual([]);

    const results = await db
      .select({ url: schema.pages.url, role: schema.pageResults.role })
      .from(schema.pageResults)
      .innerJoin(schema.pages, eq(schema.pages.id, schema.pageResults.pageId))
      .where(eq(schema.pageResults.scanId, scanId));
    expect(results.filter((r) => r.role === 'google user').map((r) => r.url).sort()).toEqual([`${base}/dashboard`, `${base}/dashboard/reports`, `${base}/dashboard/team`]);

    const [done] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    const cov = done!.coverage as { logins: LoginCoverage[]; context: { siteAccess: { bypassHeader: boolean; stagingPassword: boolean } } };
    expect(cov.logins[0]).toMatchObject({ role: 'google user', ok: true, pages: 3 });
    expect(cov.context.siteAccess).toEqual({ bypassHeader: true, stagingPassword: true });

    // The third-party script server was called by the pages, and never got a secret.
    expect(thirdPartySaw.length).toBeGreaterThan(0);
    expect(thirdPartySaw.filter((h) => h.bypass || h.authorization)).toEqual([]);
    expect(JSON.stringify(done)).not.toContain(bypass);
    expect(JSON.stringify(done)).not.toContain(STAGING.pass);
  }, 300_000);

  it('an expired pasted session is reported, and the rest of the site is still tested', async () => {
    const { scanId, projectId } = await freshScan();
    bypass = (await rotateBypass(db, vaultKey, projectId)).value;
    await setBasicAuth(db, vaultKey, projectId, STAGING.user, STAGING.pass);
    await saveLogin(db, vaultKey, projectId, { role: 'google user', kind: 'session', loginUrl: `${base}/dashboard`, session: 'sess=signed-out-long-ago', keepDays: 7 });

    const out = await run(scanId);
    expect(out.status).toBe('done');
    const [done] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    const cov = done!.coverage as { logins: LoginCoverage[]; pagesTested: number };
    expect(cov.logins[0]).toMatchObject({ role: 'google user', ok: false, pages: 0 });
    expect(cov.logins[0]!.message).toContain('/auth/sso');
    expect(cov.logins[0]!.message).toContain('paste a fresh session');
    expect(cov.pagesTested).toBeGreaterThanOrEqual(2);
  }, 300_000);
});

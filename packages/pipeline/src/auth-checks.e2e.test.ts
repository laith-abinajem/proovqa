// End to end (needs Postgres and Chromium): a change to sign-in on the invoices project, with two saved
// test accounts. The fixed login checks run with no help from the model, with the bugs on and off.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vaultKeyFrom } from '@proov/auth-kit';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChangeCheckResult } from './change.js';
import { saveLogin } from './logins.js';
import { createScan, getOrCreateProject } from './project.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';
import type { ModelGateway } from './triage.js';
import { ACCOUNTS, NO_BUGS, startInvoicesApp, type InvoiceBugs, type InvoicesApp } from './zoo-invoices.js';

const db = createDb(TEST_DB_URL);
const vaultKey = vaultKeyFrom('e2e-vault-key-0123456789abcdef0123');
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-auth-checks-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
const AUTH_BUGS: InvoiceBugs = { ...NO_BUGS, anyPassword: true, adminPageOpen: true, clerkSeesAdmin: true, logoutKeepsSession: true };

// Signing in lands in the invoices app itself, so the way in is "already inside".
const model: ModelGateway = {
  run: (req) => Promise.resolve({ text: req.system.includes('planning how to test one code change') ? '{"pages":[],"checks":[]}' : req.system.startsWith('You help test') ? '{"inside":true,"app":"An invoices app"}' : '{"verdict":"unsure"}' }),
};

let app: InvoicesApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function scanAuthChange(bugs: InvoiceBugs, envType: 'test' | 'production', o: { logins?: boolean } = {}) {
  app = await startInvoicesApp(bugs);
  await freshSite(db, app.base);
  const { projectId } = await getOrCreateProject(db, `${app.base}/`);
  if (o.logins !== false) {
    await saveLogin(db, vaultKey, projectId, { role: 'admin', loginUrl: `${app.base}/login`, username: ACCOUNTS.admin.email, password: ACCOUNTS.admin.password, keepDays: 7 });
    await saveLogin(db, vaultKey, projectId, { role: 'clerk', loginUrl: `${app.base}/login`, username: ACCOUNTS.clerk.email, password: ACCOUNTS.clerk.password, keepDays: 7 });
  }
  const scanId = await createScan(db, `${app.base}/`, { maxPages: 8, maxFullPages: 1, envType, change: { files: [{ path: 'src/auth/verify-token.ts', status: 'modified', additions: 1, deletions: 1, patch: '-  if (expired(t)) return null;\n+  if (expired(t, now)) return null;' }] } });
  const out = await runScan(scanId, { db, storage, vaultKey, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 8, maxFullPages: 1 }, ai: { makeGateway: () => model } });
  expect(out.status).toBe('done');
  const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  const change = (row!.coverage as { change: { results: ChangeCheckResult[]; notes: string[] } }).change;
  const findings = await db.select({ ruleId: schema.findings.ruleId, type: schema.findings.type, title: schema.findings.title }).from(schema.findings).where(eq(schema.findings.scanId, scanId));
  return { change, outcome: Object.fromEntries(change.results.map((r) => [r.name, r.outcome])), authRules: findings.filter((f) => (f.ruleId ?? '').startsWith('auth-')) };
}

describe('login checks of a change to sign-in (end to end)', () => {
  it('finds a wrong password that signs in, an open page, a logout that does nothing and a page another account can reach', async () => {
    const run = await scanAuthChange(AUTH_BUGS, 'test');
    expect(run.outcome['Login: a wrong password is refused']).toBe('failed');
    expect(run.outcome['Login: "admin" pages are closed to a visitor']).toBe('failed');
    expect(run.outcome['Login: "clerk" pages are closed to a visitor']).toBe('passed');
    expect(run.outcome['Login: "admin" logs out']).toBe('failed');
    expect(run.outcome['Login: an ended "admin" session closes its pages']).toBe('passed');
    expect(run.outcome['Login: "clerk" stays out of what only "admin" reaches']).toBe('not-verified');
    expect(run.authRules.map((f) => [f.ruleId, f.type]).sort()).toEqual(
      [
        ['auth-wrong-password-accepted', 'bug'],
        ['auth-page-open', 'bug'],
        ['auth-logout-keeps-session', 'bug'],
        ['auth-logout-keeps-session', 'bug'],
        ['auth-role-reach', 'needs-review'],
      ].sort(),
    );
    expect(run.authRules.find((f) => f.ruleId === 'auth-page-open')!.title).toBe('A signed-in page opens with no login: /admin/users');
    expect(run.authRules.find((f) => f.ruleId === 'auth-role-reach')!.title).toBe('"clerk" can open a page only "admin" reached: /admin/users');
    expect(app!.wrongPasswords).toBe(1);
    expect(app!.logouts).toBeGreaterThan(0);
  }, 300_000);

  it('stays quiet on the same site with the bugs fixed', async () => {
    const run = await scanAuthChange(NO_BUGS, 'test');
    expect(run.authRules).toEqual([]);
    expect(run.outcome['Login: a wrong password is refused']).toBe('passed');
    expect(run.outcome['Login: "admin" pages are closed to a visitor']).toBe('passed');
    expect(run.outcome['Login: "admin" logs out']).toBe('passed');
    expect(run.outcome['Login: an ended "clerk" session closes its pages']).toBe('passed');
    expect(run.outcome['Login: "clerk" stays out of what only "admin" reaches']).toBe('passed');
  }, 300_000);

  it('on production it only reads: no wrong password, no logout, and one account never opens another account’s pages', async () => {
    const run = await scanAuthChange(AUTH_BUGS, 'production');
    expect(run.outcome['Login: a wrong password is refused']).toBe('not-verified');
    expect(run.outcome['Login: "admin" logs out']).toBe('not-verified');
    expect(run.outcome['Login: "admin" pages are closed to a visitor']).toBe('failed');
    expect(Object.keys(run.outcome).some((n) => n.includes('stays out of'))).toBe(false);
    expect(run.authRules.map((f) => f.ruleId)).toEqual(['auth-page-open']);
    expect(app!.wrongPasswords).toBe(0);
    expect(app!.logouts).toBe(0);
  }, 300_000);

  it('says so when a change touches sign-in and the site has no saved test login', async () => {
    const run = await scanAuthChange(NO_BUGS, 'test', { logins: false });
    expect(run.change.results).toEqual([]);
    expect(run.change.notes.join(' ')).toMatch(/touches signing in, but the site has no saved test login/);
  }, 300_000);
});

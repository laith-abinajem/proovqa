// End to end (needs Postgres and Chromium): a backend-only change on the invoices project. A scripted
// model plans API calls from the diff; the real scan makes them, signed in, with the bugs on and off.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vaultKeyFrom } from '@proov/auth-kit';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { runApiChecks } from './api-checks.js';
import type { ChangeCheckResult } from './change.js';
import { saveLogin } from './logins.js';
import { createScan, getOrCreateProject } from './project.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';
import type { ModelGateway } from './triage.js';
import { ACCOUNTS, ALL_BUGS, NO_BUGS, startInvoicesApp, type InvoiceBugs, type InvoicesApp } from './zoo-invoices.js';

const db = createDb(TEST_DB_URL);
const vaultKey = vaultKeyFrom('e2e-vault-key-0123456789abcdef0123');
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-api-checks-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });

const PLAN = {
  pages: [],
  checks: [],
  api: [
    { name: 'Read one invoice', method: 'GET', path: '/api/invoices/7', role: 'admin', verify: 'It holds the customer and the total', expectFields: ['customer', 'total'] },
    { name: 'List the invoices', method: 'GET', path: '/api/invoices', role: 'admin', verify: 'It holds the invoices', expectFields: ['invoices'] },
    { name: 'Create an invoice', method: 'POST', path: '/api/invoices', role: 'admin', body: { customer: 'proov-test', total: 10 }, verify: 'It answers the new invoice', expectStatus: [201], expectFields: ['id'] },
    { name: 'A guessed endpoint', method: 'GET', path: '/api/no-such-thing', role: 'admin', verify: 'It answers' },
    { name: 'Pay an invoice', method: 'POST', path: '/api/payment', role: 'admin', body: { invoice: 7 }, verify: 'It is paid' },
    { name: 'Delete an invoice', method: 'DELETE', path: '/api/invoices/7', role: 'admin', verify: 'It is gone' },
  ],
};

const REVIEW_AGREES = '{"tests":true}';

const model = (asked: string[], reviewed: string[], review: string): ModelGateway => ({
  run(req) {
    if (req.system.includes('planning how to test one code change')) {
      asked.push(req.prompt);
      return Promise.resolve({ text: JSON.stringify(PLAN) });
    }
    if (req.system.startsWith('You review one API call')) {
      reviewed.push(req.prompt);
      return Promise.resolve({ text: review });
    }
    // Signing in lands in the invoices app itself: nothing stands in the way.
    if (req.system.startsWith('You help test')) return Promise.resolve({ text: '{"inside":true,"app":"An invoices app"}' });
    return Promise.resolve({ text: '{"verdict":"unsure"}' });
  },
});

let app: InvoicesApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function scanChange(bugs: InvoiceBugs, envType: 'test' | 'production', review = REVIEW_AGREES) {
  app = await startInvoicesApp(bugs);
  await freshSite(db, app.base);
  const { projectId } = await getOrCreateProject(db, `${app.base}/`);
  await saveLogin(db, vaultKey, projectId, { role: 'admin', loginUrl: `${app.base}/login`, username: ACCOUNTS.admin.email, password: ACCOUNTS.admin.password, keepDays: 7 });
  const scanId = await createScan(db, `${app.base}/`, { maxPages: 3, maxFullPages: 1, envType, change: { summary: 'The invoices API now checks its input.', files: [{ path: 'api/invoices.ts', status: 'modified', additions: 4, deletions: 1, patch: '+  if (!isValid(body)) return badRequest();' }] } });
  const asked: string[] = [];
  const reviewed: string[] = [];
  const out = await runScan(scanId, { db, storage, vaultKey, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 3, maxFullPages: 1 }, ai: { makeGateway: () => model(asked, reviewed, review) } });
  expect(out.status).toBe('done');
  const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  const results = (row!.coverage as { change: { results: ChangeCheckResult[] } }).change.results;
  const findings = await db.select({ ruleId: schema.findings.ruleId, type: schema.findings.type, title: schema.findings.title, actual: schema.findings.actual }).from(schema.findings).where(eq(schema.findings.scanId, scanId));
  return { results, findings, asked, reviewed, outcome: Object.fromEntries(results.map((r) => [r.name, r.outcome])), apiRules: findings.filter((f) => /^api-(check|bad-input|open|accepts)/.test(f.ruleId ?? '')) };
}

describe('API checks of a change (end to end)', () => {
  it('sends nothing, not even a saved token, to an address off the owner’s site', async () => {
    const sent: string[] = [];
    const context = { request: { fetch: async (url: string) => (sent.push(url), { status: () => 200, headers: () => ({}), text: async () => '{}' }) }, close: async () => {} };
    const runs = await runApiChecks({
      checks: [{ name: 'Moved', method: 'GET', url: 'https://elsewhere.test/api/x', verify: 'It answers', role: 'API token' }],
      sweep: [],
      newContext: async () => context as never,
      allowWrites: true,
      origin: 'https://elsewhere.test',
      site: 'https://shop.test/',
      headers: {},
      landingOf: () => undefined,
      apiToken: { role: 'API token', value: 'secret-token' },
      refuse: () => null,
    });
    expect(sent).toEqual([]);
    expect(runs[0]!.result).toMatchObject({ outcome: 'not-verified', reason: "elsewhere.test is not the site's own address, so nothing was sent to it." });
  });

  it('with no plan at all, the sweep finds an open endpoint and a crash the code declares', async () => {
    app = await startInvoicesApp(ALL_BUGS);
    await freshSite(db, app.base);
    const { projectId } = await getOrCreateProject(db, `${app.base}/`);
    await saveLogin(db, vaultKey, projectId, { role: 'admin', loginUrl: `${app.base}/login`, username: ACCOUNTS.admin.email, password: ACCOUNTS.admin.password, keepDays: 7 });
    const scanId = await createScan(db, `${app.base}/`, { maxPages: 8, maxFullPages: 1, envType: 'production', change: { summary: 'x', routes: ['GET /api/invoices/:id', 'POST /api/invoices'] } });
    const out = await runScan(scanId, { db, storage, vaultKey, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 8, maxFullPages: 1 } });
    expect(out.status).toBe('done');
    const found = await db.select({ ruleId: schema.findings.ruleId, title: schema.findings.title, type: schema.findings.type }).from(schema.findings).where(eq(schema.findings.scanId, scanId));
    const titles = found.filter((f) => /^api-(bad-input|open)/.test(f.ruleId ?? '')).map((f) => [f.title, f.type]);
    expect(titles).toContainEqual(['GET /api/invoices/not-a-real-id answers a server error on bad input', 'bug']);
    expect(titles).toContainEqual(['GET /api/invoices answers without a login', 'needs-review']);
    expect(app.created).toEqual([]);
  }, 300_000);

  it('finds the planted bugs in a backend-only change on a test site', async () => {
    const run = await scanChange(ALL_BUGS, 'test');
    expect(run.asked[0]).toContain('<diff>');
    // What each check promised works; the crashes on bad input are their own lines, one per endpoint.
    expect(run.outcome).toEqual({
      'API: Read one invoice': 'passed',
      'API: List the invoices': 'passed',
      'API: Create an invoice': 'passed',
      'API: A guessed endpoint': 'not-verified',
      'API: Pay an invoice': 'not-verified',
      'API: GET /api/invoices/not-a-real-id with bad input': 'failed',
      'API: POST /api/invoices with bad input': 'failed',
      'API: the other endpoints': 'passed',
    });
    // The endpoints no plan chose are still called: the page's own /api/me, signed in and with no login.
    expect(run.results.find((r) => r.name === 'API: the other endpoints')!.steps.join(' ')).toMatch(/GET \/api\/me as admin answered 200.*With no login it answered 401/);
    const byRule = (id: string) => run.apiRules.filter((f) => f.ruleId === id);
    expect(byRule('api-bad-input-server-error').map((f) => [f.title, f.type]).sort()).toEqual([
      ['GET /api/invoices/not-a-real-id answers a server error on bad input', 'bug'],
      ['POST /api/invoices answers a server error on bad input', 'bug'],
    ]);
    expect(byRule('api-open-without-login').map((f) => [f.title, f.type])).toEqual([['GET /api/invoices answers without a login', 'needs-review']]);
    expect(byRule('api-bad-input-server-error')[0]!.actual).toContain('curl -X');

    const read = run.results.find((r) => r.name === 'API: Read one invoice')!;
    expect(read.steps[0]).toBe('1. GET /api/invoices/7 as admin answered 200');
    const crash = run.results.find((r) => r.name === 'API: GET /api/invoices/not-a-real-id with bad input')!;
    expect(crash.reason).toMatch(/With a malformed id it answered 500, a server error, twice/);
    expect(crash.curl).toContain('curl -X GET');
    expect(run.results.find((r) => r.name === 'API: the other endpoints')!.sweep).toBe(true);
    expect(crash.security).toBeUndefined();
    // Nothing that pays is ever sent, and a delete never reaches the plan.
    expect(run.results.find((r) => r.name === 'API: Pay an invoice')!.reason).toMatch(/never pressed/);
    expect(app!.apiCalls.some((c) => c.includes('/api/payment'))).toBe(false);
    expect(app!.apiCalls.some((c) => c.startsWith('DELETE'))).toBe(false);
    expect(app!.created.map((i) => i.customer)).toContain('proov-test');
  }, 300_000);

  it('stays quiet on the same site with the bugs fixed', async () => {
    const run = await scanChange(NO_BUGS, 'test');
    expect(run.outcome['API: Read one invoice']).toBe('passed');
    expect(run.outcome['API: List the invoices']).toBe('passed');
    expect(run.outcome['API: Create an invoice']).toBe('passed');
    expect(run.outcome['API: the other endpoints']).toBe('passed');
    expect(run.apiRules).toEqual([]);
  }, 300_000);

  it('a call whose answer does not show its promise is not called working, and neither is one nobody could look at', async () => {
    const doubted = await scanChange(NO_BUGS, 'test', '{"tests":false,"why":"It shows another customer."}');
    expect(doubted.outcome['API: Read one invoice']).toBe('not-verified');
    expect(doubted.results.find((r) => r.name === 'API: Read one invoice')!.reason).toBe('It answered, but that does not show the promise: It shows another customer.');
    expect(doubted.reviewed.some((p) => p.includes('Name: Read one invoice') && p.includes('"total"'))).toBe(true);
    // The sweep is not looked at: it promises only that an endpoint answers.
    expect(doubted.outcome['API: the other endpoints']).toBe('passed');
    const unread = await scanChange(NO_BUGS, 'test', 'not an answer');
    expect(unread.results.find((r) => r.name === 'API: Read one invoice')).toMatchObject({ outcome: 'not-verified', reason: 'It answered, but the second look at its answer was not available.' });
  }, 300_000);

  it('never writes on a production site, and still tests its reads', async () => {
    const run = await scanChange(ALL_BUGS, 'production');
    expect(run.outcome['API: Read one invoice']).toBe('passed');
    expect(run.outcome['API: GET /api/invoices/not-a-real-id with bad input']).toBe('failed');
    expect(run.outcome['API: Create an invoice']).toBe('not-verified');
    expect(run.results.find((r) => r.name === 'API: Create an invoice')!.reason).toMatch(/only on a test site/);
    expect(app!.created).toEqual([]);
    expect(app!.apiCalls.filter((c) => !c.startsWith('GET'))).toEqual([]);
  }, 300_000);
});

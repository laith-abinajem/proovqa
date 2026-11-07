// End to end (needs Postgres and Chromium): a change adds a PDF export one page into the invoices
// (works) and a discount code (broken); a scripted model plans the checks and walks them step by step.

import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vaultKeyFrom } from '@proov/auth-kit';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChangeCheckResult } from './change.js';
import { saveTracker } from './issues.js';
import { createScan } from './project.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';
import type { ModelGateway } from './triage.js';

const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-change-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
let server: Server;
let base = '';

const doc = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta name="description" content="Change test"></head><body><nav><a href="/">Home</a> <a href="/invoices">Invoices</a></nav><main><h1>${title}</h1>${body}</main></body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(s);
    if (req.url === '/') return html(doc('Home', '<p>Welcome</p>'));
    if (req.url === '/invoices')
      return html(
        doc(
          'Invoices',
          `<p><a href="/invoices/7">Invoice 7</a> — 120 JOD</p><label>Code <input id="code"></label> <button id="apply">Apply code</button><p id="m" role="status"></p>
          <script>document.getElementById('apply').onclick = () => {};</script>`,
        ),
      );
    if (req.url === '/invoices/7')
      return html(doc('Invoice 7', `<p>120 JOD</p><button id="export">Export PDF</button><p id="m" role="status"></p><script>document.getElementById('export').onclick = () => (document.getElementById('m').textContent = 'Exported');</script>`));
    return res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await freshSite(db, base);
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

const click = (role: string, name: string) => JSON.stringify({ next: { kind: 'click', target: { role, name } } });
const done = (text: string) => JSON.stringify({ done: true, expect: [{ kind: 'expect-text', text }] });

/** A scripted model: plans three checks, then walks each one turn at a time from what it is shown. */
function scripted(): ModelGateway & { turns: string[] } {
  const turns: string[] = [];
  return {
    turns,
    run(req) {
      if (req.system.includes('planning how to test one code change')) {
        return Promise.resolve({
          text: JSON.stringify({
            pages: ['/invoices'],
            checks: [
              { name: 'Export an invoice', verify: 'The invoice page says Exported', startUrl: '/invoices' },
              { name: 'Apply a discount code', verify: 'The page says Discount applied', startUrl: '/invoices' },
              { name: 'Print an invoice', verify: 'A print view opens', startUrl: '/invoices' },
            ],
          }),
        });
      }
      if (req.system.includes('one step at a time')) {
        const p = req.prompt;
        turns.push(p);
        const did = (s: string) => p.includes(`${s} — done`);
        if (p.includes('Name: Export an invoice')) return Promise.resolve({ text: !did('Click link "Invoice 7"') ? click('link', 'Invoice 7') : !did('Click button "Export PDF"') ? click('button', 'Export PDF') : done('Exported') });
        if (p.includes('Name: Apply a discount code')) {
          if (!did('Type "SAVE10" into textbox "Code"')) return Promise.resolve({ text: JSON.stringify({ next: { kind: 'fill', target: { role: 'textbox', name: 'Code' }, value: 'SAVE10' } }) });
          return Promise.resolve({ text: !did('Click button "Apply code"') ? click('button', 'Apply code') : done('Discount applied') });
        }
        return Promise.resolve({ text: p.includes('✗ Click button "Print"') ? click('button', 'Print all') : click('button', 'Print') });
      }
      if (req.system.startsWith('You review one browser test')) return Promise.resolve({ text: '{"tests":true}' });
      return Promise.resolve({ text: '{"verdict":"unsure"}' });
    },
  };
}

type ChangeCov = { change?: { summary?: string; pages: string[]; notes: string[]; results: ChangeCheckResult[] } };

describe('testing a change (end to end)', () => {
  it('plans the checks and walks each one page by page: a pass two pages deep, a confirmed failure, and an honest "not verified"', async () => {
    const model = scripted();
    const scanId = await createScan(db, `${base}/`, { maxPages: 3, maxFullPages: 2, envType: 'production', change: { summary: 'Invoices can be exported as PDF from their own page, and a discount code can be applied.' } });
    const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 3, maxFullPages: 2 }, ai: { makeGateway: () => model } });
    expect(out.status).toBe('done');
    const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    const change = (row!.coverage as ChangeCov).change!;

    expect(change.summary).toMatch(/exported as PDF/);
    // A change test stays on the change: the main journeys are not walked.
    expect((row!.coverage as { journeys?: unknown }).journeys).toBeUndefined();
    expect(change.pages).toContain(`${base}/invoices`);
    expect(change.results.map((r) => [r.name, r.outcome])).toEqual([
      ['Export an invoice', 'passed'],
      ['Apply a discount code', 'failed'],
      ['Print an invoice', 'not-verified'],
    ]);
    // The export is a page deeper: the model saw the invoice's own page before pressing it.
    const second = model.turns.find((t) => t.includes('Name: Export an invoice') && t.includes('1. Click link "Invoice 7" — done'))!;
    expect(second).toContain(`Address now: <address>${base}/invoices/7</address>`);
    expect(second).toContain('button "Export PDF"');
    expect(change.results[0]!.steps).toEqual(['1. Click link "Invoice 7"', '2. Click button "Export PDF"', '3. Check "Exported" is shown']);
    expect(change.results[1]!.steps).toEqual(['1. Type "SAVE10" into textbox "Code"', '2. Click button "Apply code"', '3. Check "Discount applied" is shown']);
    expect(change.results[2]!.reason).toMatch(/Proov could not take a step/);

    // Only the confirmed failure is a bug; a step Proov could not take is not.
    const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
    const failed = findings.filter((f) => f.ruleId === 'change-check-failed');
    expect(failed.map((f) => [f.title, f.type])).toEqual([['The change does not work: Apply a discount code', 'bug']]);
  }, 300_000);

  it('a ticket that reached "ready to test": read from the site’s tracker, tested, and the result posted on it', async () => {
    const vaultKey = vaultKeyFrom('unit-vault-key-0123456789abcdef0123');
    const model = scripted();
    const planned: string[] = [];
    const watched: ModelGateway = { run: (req) => (req.system.includes('planning how to test one code change') && planned.push(req.prompt), model.run(req)) };
    const scanId = await createScan(db, `${base}/`, { maxPages: 3, maxFullPages: 2, envType: 'production', change: { refTexts: ['#45'], reportTo: '#45' } });
    const [{ projectId }] = (await db.select({ projectId: schema.scans.projectId }).from(schema.scans).where(eq(schema.scans.id, scanId))) as [{ projectId: string }];
    await db.update(schema.scans).set({ options: { maxPages: 3, maxFullPages: 2, envType: 'production', change: { refTexts: ['#45'], reportTo: '#45', trackerProjectId: projectId } } }).where(eq(schema.scans.id, scanId));
    await saveTracker(db, vaultKey, projectId, 'github', 'GitHub · acme/shop', { kind: 'github', token: 'x'.repeat(30), repo: 'acme/shop' });
    const comments: { key: string; markdown: string }[] = [];
    const orgs: string[] = [];
    const told: string[][] = [];
    const out = await runScan(scanId, {
      db,
      storage,
      vaultKey,
      trustTargets: true,
      userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)',
      defaults: { maxPages: 3, maxFullPages: 2 },
      ai: { makeGateway: (orgId, knownSecrets) => (orgs.push(orgId), told.push(knownSecrets), watched) },
      findTicket: async (_config, texts) => (texts.includes('#45') ? { key: '#45', title: 'Export invoices as PDF', body: 'An invoice can be exported; a discount code applies 10%.', url: 'https://github.com/acme/shop/issues/45' } : null),
      commentOnTicket: async (_config, key, markdown) => void comments.push({ key, markdown }),
      reportUrl: (id) => `https://proov.test/#/scan/${id}`,
    });
    expect(out.status).toBe('done');
    expect(planned[0]).toContain('Export invoices as PDF');
    // The AI is charged to the site's own organization (its plan's monthly allowance).
    const [site] = await db.select({ orgId: schema.projects.orgId }).from(schema.projects).where(eq(schema.projects.id, projectId));
    expect(orgs).toEqual([site!.orgId]);
    // The gateway is told the site's saved secrets, to strip from every prompt of this scan.
    expect(told).toEqual([['x'.repeat(30)]]);
    expect(comments).toHaveLength(1);
    expect(comments[0]!.key).toBe('#45');
    expect(comments[0]!.markdown).toMatch(/^<!-- proov:change-test -->\n\*\*❌ Don't merge yet:\*\* 1 of 3 checks failed/);
    expect(comments[0]!.markdown).toContain('- ❌ Apply a discount code: ');
    expect(comments[0]!.markdown).toContain(`[Full report](https://proov.test/#/scan/${scanId})`);
    const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    expect((row!.coverage as ChangeCov).change!.notes).toContain('The result was posted on #45 in GitHub · acme/shop.');
  }, 300_000);

  it('without AI, the change is not planned: it says so, and runs no checks', async () => {
    const scanId = await createScan(db, `${base}/`, { maxPages: 2, maxFullPages: 1, envType: 'production', change: { summary: 'Invoices can be exported.', pages: [`${base}/invoices`] } });
    const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 2, maxFullPages: 1 } });
    expect(out.status).toBe('done');
    const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    const change = (row!.coverage as ChangeCov).change!;
    expect(change.results).toEqual([]);
    expect(change.pages).toEqual([`${base}/invoices`]);
    expect(change.notes.join(' ')).toMatch(/AI is off/);
  }, 300_000);
});

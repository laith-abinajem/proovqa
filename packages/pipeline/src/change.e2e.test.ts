// End to end (needs Postgres and Chromium): a change adds a working PDF export and a broken discount
// code; a scripted model plans the checks and writes their steps from the real page outline.

import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChangeCheckResult } from './change.js';
import { createScan } from './project.js';
import { runScan } from './scan.js';
import { TEST_DB_URL } from './test-db.js';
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
          `<p>Invoice 7 — 120 JOD</p><button id="export">Export PDF</button> <label>Code <input id="code"></label> <button id="apply">Apply code</button><p id="m" role="status"></p>
          <script>document.getElementById('export').onclick = () => (document.getElementById('m').textContent = 'Exported');
          document.getElementById('apply').onclick = () => {};</script>`,
        ),
      );
    return res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

/** A scripted model: plans three checks, writes steps for each, and stays unsure about everything else. */
function scripted(): ModelGateway & { outlines: string[] } {
  const outlines: string[] = [];
  return {
    outlines,
    run(req) {
      if (req.system.includes('planning how to test one code change')) {
        return Promise.resolve({
          text: JSON.stringify({
            pages: ['/invoices'],
            checks: [
              { name: 'Export an invoice', verify: 'The page says Exported', startUrl: '/invoices' },
              { name: 'Apply a discount code', verify: 'The page says Discount applied', startUrl: '/invoices' },
              { name: 'Print an invoice', verify: 'A print view opens', startUrl: '/invoices' },
            ],
          }),
        });
      }
      if (req.system.includes('turn one website check into browser steps')) {
        outlines.push(req.prompt);
        const steps = req.prompt.includes('Export an invoice')
          ? [{ kind: 'click', target: { role: 'button', name: 'Export PDF' } }, { kind: 'expect-text', text: 'Exported' }]
          : req.prompt.includes('Apply a discount code')
            ? [{ kind: 'fill', target: { role: 'textbox', name: 'Code' }, value: 'SAVE10' }, { kind: 'click', target: { role: 'button', name: 'Apply code' } }, { kind: 'expect-text', text: 'Discount applied' }]
            : [{ kind: 'click', target: { role: 'button', name: 'Print' } }, { kind: 'expect-url', contains: '/print' }];
        return Promise.resolve({ text: JSON.stringify({ steps }) });
      }
      return Promise.resolve({ text: '{"verdict":"unsure"}' });
    },
  };
}

type ChangeCov = { change?: { summary?: string; pages: string[]; notes: string[]; results: ChangeCheckResult[] } };

describe('testing a change (end to end)', () => {
  it('plans the checks, runs each from the real page outline: a pass, a confirmed failure, and an honest "not verified"', async () => {
    const model = scripted();
    const scanId = await createScan(db, `${base}/`, { maxPages: 3, maxFullPages: 2, envType: 'production', change: { summary: 'Invoices can be exported as PDF, and a discount code can be applied.' } });
    const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 3, maxFullPages: 2 }, ai: { makeGateway: () => model } });
    expect(out.status).toBe('done');
    const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    const change = (row!.coverage as ChangeCov).change!;

    expect(change.summary).toMatch(/exported as PDF/);
    expect(change.pages).toContain(`${base}/invoices`);
    expect(change.results.map((r) => [r.name, r.outcome])).toEqual([
      ['Export an invoice', 'passed'],
      ['Apply a discount code', 'failed'],
      ['Print an invoice', 'not-verified'],
    ]);
    // The steps were written from the page as it is: its outline went to the model.
    expect(model.outlines[0]).toContain('button "Export PDF"');
    expect(change.results[1]!.steps).toEqual(['1. Type "SAVE10" into textbox "Code"', '2. Click button "Apply code"', '3. Check "Discount applied" is shown']);

    // Only the confirmed failure is a bug; a step Proov could not take is not.
    const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
    const failed = findings.filter((f) => f.ruleId === 'change-check-failed');
    expect(failed.map((f) => [f.title, f.type])).toEqual([['The change does not work: Apply a discount code', 'bug']]);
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

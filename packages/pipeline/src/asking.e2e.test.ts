// End to end (needs Postgres and Chromium): a garage app takes only a VIN it knows, so a journey cannot finish
// until the person who started the scan says which; asked on the scan's page, their answer finishes it.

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
import { answerScan } from './questions.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';
import type { ModelGateway } from './triage.js';

const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-asking-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
const VIN = 'PROOV-VIN-42';
let server: Server;
let base = '';

const doc = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta name="description" content="A garage"></head><body><nav><a href="/">Home</a> <a href="/vehicles/new">New vehicle</a></nav><main><h1>${title}</h1>${body}</main></body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(s);
    const path = (req.url ?? '/').split('?')[0];
    if (path === '/') return html(doc('Garage', '<p>Your vehicles and services.</p>'));
    if (path === '/vehicles/new')
      return html(
        doc(
          'New vehicle',
          `<label>VIN <input id="vin"></label> <button id="save">Save vehicle</button><p id="m" role="status"></p>
<script>document.getElementById('save').onclick = () => { const v = document.getElementById('vin').value; document.getElementById('m').textContent = v === '${VIN}' ? 'Vehicle saved: ' + v : 'This VIN is not registered'; };</script>`,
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

const asked: string[] = [];
/** Plans one journey; walks it only once told the VIN, and asks the owner for it otherwise. */
const scripted: ModelGateway = {
  run: async (req) => {
    if (req.system.includes('choosing the main journeys')) return { text: JSON.stringify({ checks: [{ name: 'Add a vehicle', verify: 'The vehicle is saved with its VIN', startUrl: `${base}/vehicles/new` }] }) };
    if (req.system.includes('Some journeys could not be finished')) {
      asked.push(req.prompt);
      return { text: JSON.stringify({ questions: [{ ask: 'Which VIN may a test vehicle use?', why: 'The app takes only registered VINs.', options: [], for: [0] }] }) };
    }
    if (req.system.includes('one step at a time')) {
      const p = req.prompt;
      if (!p.includes(`The owner said: ${VIN}`)) return { text: '{"need":"Which VIN may a test vehicle use? The app refuses made-up ones."}' };
      if (!p.includes(`Type "${VIN}" into textbox "VIN" — done`)) return { text: JSON.stringify({ next: { kind: 'fill', target: { role: 'textbox', name: 'VIN' }, value: VIN } }) };
      if (!p.includes('Click button "Save vehicle" — done')) return { text: JSON.stringify({ next: { kind: 'click', target: { role: 'button', name: 'Save vehicle' } } }) };
      return { text: JSON.stringify({ done: true, expect: [{ kind: 'expect-text', text: `Vehicle saved: ${VIN}` }] }) };
    }
    if (req.system.startsWith('You review one browser test')) return { text: '{"tests":true}' };
    return { text: '{"verdict":"unsure"}' };
  },
};

/** The person at the scan's page: answers each question once it shows. */
function answering(scanId: string, answer: string | null): () => void {
  const timer = setInterval(() => {
    void (async () => {
      const [row] = await db.select({ q: schema.scans.questions }).from(schema.scans).where(eq(schema.scans.id, scanId));
      const open = (row?.q ?? []).filter((q) => !q.answer && !q.skipped);
      if (open.length && answer) await answerScan(db, scanId, { answers: open.map((q) => ({ id: q.id, answer })) });
    })();
  }, 300);
  return () => clearInterval(timer);
}

async function scan(o: { ask: boolean; answer: string | null; waitMs?: number }) {
  await freshSite(db, base);
  const scanId = await createScan(db, `${base}/`, { maxPages: 3, maxFullPages: 1, envType: 'production', conditions: false, ...(o.ask ? { ask: true } : {}) });
  const stop = answering(scanId, o.answer);
  try {
    const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 3, maxFullPages: 1 }, ai: { makeGateway: () => scripted }, ...(o.waitMs ? { answerWaitMs: o.waitMs } : {}) });
    const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    return { out, row: row!, journeys: (row!.coverage as { journeys: { results: ChangeCheckResult[]; notes: string[] } }).journeys };
  } finally {
    stop();
  }
}

describe('a scan that asks what only its owner knows (end to end)', () => {
  it('asks for the VIN on the scan, keeps testing, and finishes the journey with the answer', async () => {
    asked.length = 0;
    const { out, row, journeys } = await scan({ ask: true, answer: VIN });
    expect(out.status).toBe('done');
    expect(asked[0]).toContain('The tester needs to know: Which VIN may a test vehicle use?');
    expect(row.questions).toEqual([expect.objectContaining({ ask: 'Which VIN may a test vehicle use?', answer: VIN, for: [0] })]);
    expect(journeys.results.map((r) => [r.name, r.outcome])).toEqual([['Add a vehicle', 'passed']]);
    expect(journeys.results[0]!.owner).toEqual([{ ask: 'Which VIN may a test vehicle use?', answer: VIN }]);
    expect(journeys.results[0]!.steps).toEqual([`1. Type "${VIN}" into textbox "VIN"`, '2. Click button "Save vehicle"', `3. Check "Vehicle saved: ${VIN}" is shown`]);
  }, 300_000);

  it('with nobody answering, goes on after its wait and says what it asked', async () => {
    const { out, row, journeys } = await scan({ ask: true, answer: null, waitMs: 1500 });
    expect(out.status).toBe('done');
    expect(row.questions?.map((q) => q.answer)).toEqual([undefined]);
    expect(journeys.results.map((r) => [r.outcome, r.need])).toEqual([['not-verified', 'Which VIN may a test vehicle use? The app refuses made-up ones.']]);
    expect(journeys.notes).toContain('Proov asked "Which VIN may a test vehicle use?" and had no answer in time, so it went on without one.');
  }, 300_000);

  it('a scan nobody started from the dashboard asks nothing', async () => {
    asked.length = 0;
    const { row, journeys } = await scan({ ask: false, answer: VIN });
    expect(row.questions).toBeNull();
    expect(asked).toEqual([]);
    expect(journeys.results.map((r) => r.outcome)).toEqual(['not-verified']);
  }, 300_000);
});

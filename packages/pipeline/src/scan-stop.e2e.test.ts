// A scan that must not be held up (needs Postgres and Chromium): a page that never answers a browser, and
// someone pressing Stop halfway. Either way the scan ends, and keeps what it found.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { createScan } from './project.js';
import { requestStop, runScan, type RunOptions } from './scan.js';
import { recomputeVerdict } from './report-data.js';
import { freshSite, TEST_DB_URL } from './test-db.js';
import type { ModelGateway } from './triage.js';

const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-stop-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
const PAGES = ['/', ...Array.from({ length: 11 }, (_, i) => `/p${i}`)];
const html = (title: string) => `<!doctype html><html lang="en"><head><title>${title}</title><meta name="viewport" content="width=device-width"></head><body><main><h1>${title}</h1>${PAGES.map((p) => `<a href="${p}">${p}</a> `).join('')}</main></body></html>`;

let server: Server | null = null;
afterEach(async () => {
  server?.closeAllConnections();
  await new Promise((r) => (server ? server.close(r) : r(null)));
  server = null;
});

/** A site whose browser-only requests to `/stuck` are never answered; the crawler, which is no browser, is. */
async function start(stuckForBrowsers = false): Promise<string> {
  server = createServer((req, res) => {
    if (stuckForBrowsers && req.url === '/stuck' && /Chrome\//.test(req.headers['user-agent'] ?? '')) return;
    res.writeHead(200, { 'content-type': 'text/html' }).end(html(req.url ?? ''));
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  await freshSite(db, base);
  return base;
}

const options = (more: Partial<RunOptions> = {}): RunOptions => ({ db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 12, maxFullPages: 12 }, ...more });
const scanRow = async (id: string) => (await db.select().from(schema.scans).where(eq(schema.scans.id, id)))[0]!;
const notCovered = (row: { coverage: unknown }) => (row.coverage as { notCovered: string[] }).notCovered;

describe('a scan is never held up', () => {
  it('a page that never answers: the watchdog closes its browser, and the scan ends with the rest', async () => {
    const base = await start(true);
    const scanId = await createScan(db, `${base}stuck`, { maxPages: 1, maxFullPages: 1, onlyPage: true, conditions: false });
    const t0 = Date.now();
    const out = await runScan(scanId, options({ idleMs: 4000 }));
    expect(out.status).toBe('done');
    // Far under the page's own limit of 150 seconds.
    expect(Date.now() - t0).toBeLessThan(100_000);
    const row = await scanRow(scanId);
    expect(notCovered(row).join(' ')).toMatch(/stopped responding/);
    expect(out.verdict?.verdict).not.toBe('ready');
  }, 200_000);

  it('Stop while pages are being tested: no new page starts, and what was found is saved', async () => {
    const base = await start();
    const scanId = await createScan(db, base, { maxPages: 12, maxFullPages: 12, conditions: false });
    const running = runScan(scanId, options());
    await expect
      .poll(async () => ((await scanRow(scanId)).progress as { pagesDone?: number } | null)?.pagesDone ?? 0, { timeout: 120_000, interval: 500 })
      .toBeGreaterThanOrEqual(1);
    expect(await requestStop(db, scanId)).toBe('stopping');
    const out = await running;
    expect(out.status).toBe('done');
    expect(out.pagesTested).toBeGreaterThan(0);
    expect(out.pagesTested).toBeLessThan(PAGES.length);
    const row = await scanRow(scanId);
    expect(row.status).toBe('done');
    expect(notCovered(row)[0]).toMatch(/^You stopped the scan/);
    expect(out.verdict?.verdict).not.toBe('ready');
  }, 300_000);

  it('Stop while the AI plans, when no browser is open: nothing reaches the site again, and no test data is sent', async () => {
    const browserRequests: number[] = [];
    const posts: string[] = [];
    server = createServer((req, res) => {
      if (req.method === 'POST') posts.push(req.url ?? '');
      if (/Chrome\//.test(req.headers['user-agent'] ?? '')) browserRequests.push(Date.now());
      res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html lang="en"><head><title>Contact</title><meta name="viewport" content="width=device-width"></head><body><main><h1>Contact</h1><form method="post" action="/contact"><label>Email <input name="email" type="email" required></label><button>Send</button></form></main></body></html>`);
    });
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    await freshSite(db, base);
    const scanId = await createScan(db, base, { maxPages: 1, maxFullPages: 1, submitForms: true, envType: 'test', conditions: false });
    let stoppedAt = 0;
    let testerAsked = 0;
    const model: ModelGateway = {
      run: async (req) => {
        if (req.system.includes('choosing the main journeys')) {
          expect(await requestStop(db, scanId)).toBe('stopping');
          await expect.poll(async () => ((await scanRow(scanId)).progress as { stopping?: string } | null)?.stopping, { timeout: 40_000, interval: 300 }).toBe('asked');
          stoppedAt = Date.now();
          return { text: JSON.stringify({ checks: [{ name: 'Send the form', verify: 'The form is sent', startUrl: base }] }) };
        }
        if (req.system.includes('one step at a time')) testerAsked++;
        return { text: '{"verdict":"unsure"}' };
      },
    };
    const out = await runScan(scanId, options({ ai: { makeGateway: () => model } }));
    expect(stoppedAt).toBeGreaterThan(0);
    expect(out.status).toBe('done');
    expect(out.pagesTested).toBe(1);
    expect(testerAsked).toBe(0);
    expect(posts).toEqual([]);
    expect(browserRequests.filter((at) => at > stoppedAt)).toEqual([]);
    expect(out.verdict?.verdict).not.toBe('ready');
    // And a review action afterwards cannot bring Ready back.
    await recomputeVerdict(db, scanId);
    const row = await scanRow(scanId);
    expect(row.verdict).not.toBe('ready');
    expect((row.checklist as { key: string }[]).some((i) => i.key === 'scan-finished')).toBe(true);
  }, 300_000);

  it('Stop before a scan begins: it never runs', async () => {
    const base = await start();
    const scanId = await createScan(db, base, { maxPages: 1, maxFullPages: 1 });
    expect(await requestStop(db, scanId)).toBe('stopped');
    expect(await scanRow(scanId)).toMatchObject({ status: 'failed', error: 'You stopped the scan before it began.' });
    expect((await runScan(scanId, options())).status).toBe('failed');
    expect(await requestStop(db, scanId)).toBe('finished');
  }, 60_000);

  it('the saved progress shows the checks, the last activity and a bar that never goes back', async () => {
    const base = await start();
    const scanId = await createScan(db, base, { maxPages: 2, maxFullPages: 2 });
    const seen: { percent: number; stage: string }[] = [];
    const running = runScan(scanId, options());
    let finished = false;
    void running.finally(() => (finished = true));
    let withSteps: { steps?: { key: string }[]; activeAt?: string; pages?: unknown[] } | null = null;
    while (!finished) {
      const p = (await scanRow(scanId)).progress as { percent?: number; stage?: string; steps?: { key: string }[]; activeAt?: string; pages?: unknown[] } | null;
      if (p?.percent !== undefined && p.stage && p.stage !== 'done') seen.push({ percent: p.percent, stage: p.stage });
      if (p?.stage === 'steps' && p.steps?.length) withSteps = p;
      await new Promise((r) => setTimeout(r, 150));
    }
    expect((await running).status).toBe('done');
    const percents = seen.map((s) => s.percent);
    expect(percents).toEqual([...percents].sort((a, b) => a - b));
    expect(seen.some((s) => s.stage === 'steps')).toBe(true);
    expect(withSteps!.activeAt).toBeDefined();
    // The list of pages is still there while the later checks run.
    expect(withSteps!.pages!.length).toBeGreaterThan(0);
  }, 300_000);
});

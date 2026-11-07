// End to end (needs Postgres and Chromium): a small shop whose money tour works and whose search is
// broken; a scripted model plans the journeys and walks them; "Place order" is never pressed.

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
import type { ChecklistRow } from './checklist.js';
import { createScan } from './project.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';
import type { ModelGateway } from './triage.js';

const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-journeys-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
let server: Server;
let base = '';
let orders = 0;

const doc = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta name="description" content="Journey test shop"></head><body><nav><a href="/">Home</a> <a href="/search">Search</a> <a href="/cart">Cart</a></nav><main><h1>${title}</h1>${body}</main></body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(s);
    const path = (req.url ?? '/').split('?')[0];
    if (req.method === 'POST' && path === '/api/order') {
      orders++;
      return res.writeHead(201, { 'content-type': 'application/json' }).end('{"ok":true}');
    }
    if (path === '/') return html(doc('Shop', '<p>New this week:</p><a href="/p/case">Phone case</a>'));
    if (path === '/p/case')
      return html(
        doc(
          'Phone case',
          `<p>50 SAR</p><button id="add">Add to cart</button><p id="m" role="status"></p>
<script>document.getElementById('add').onclick = () => { localStorage.setItem('cart', 'Phone case'); document.getElementById('m').textContent = 'Added to your cart'; };</script>`,
        ),
      );
    if (path === '/cart')
      return html(doc('Cart', `<ul id="items"></ul><a href="/checkout">Checkout</a><script>const c = localStorage.getItem('cart'); document.getElementById('items').innerHTML = c ? '<li>' + c + ' — 50 SAR</li>' : '<li>Your cart is empty</li>';</script>`));
    if (path === '/checkout')
      return html(
        doc(
          'Checkout',
          `<p id="sum"></p><button id="order">Place order</button>
<script>document.getElementById('sum').textContent = 'Order: ' + (localStorage.getItem('cart') || 'nothing') + ' — total 50 SAR'; document.getElementById('order').onclick = () => fetch('/api/order', { method: 'POST' });</script>`,
        ),
      );
    if (path === '/search')
      return html(
        doc(
          'Search',
          `<label>Search <input id="q"></label> <button id="go">Search</button><p id="r" role="status"></p>
<script>document.getElementById('go').onclick = () => { document.getElementById('r').textContent = 'No results'; };</script>`,
        ),
      );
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

/** Plans the money tour and a search; walks each from what it is shown, and tries to order once. */
function scripted(): ModelGateway {
  let triedToOrder = false;
  return {
    run(req) {
      if (req.system.includes('choosing the main journeys')) {
        return Promise.resolve({
          text: JSON.stringify({
            checks: [
              { name: 'Money tour: from a product to checkout', verify: 'A product is in the cart with its price, and the checkout opens.', startUrl: `${base}/` },
              { name: 'Search the shop', verify: 'Searching for "case" lists the Phone case.', startUrl: `${base}/search` },
            ],
          }),
        });
      }
      if (req.system.includes('one step at a time')) {
        const p = req.prompt;
        const did = (s: string) => p.includes(`${s} — done`);
        if (p.includes('Name: Money tour')) {
          if (!did('Click link "Phone case"')) return Promise.resolve({ text: click('link', 'Phone case') });
          if (!did('Click button "Add to cart"')) return Promise.resolve({ text: click('button', 'Add to cart') });
          if (!did('Click link "Cart"')) return Promise.resolve({ text: click('link', 'Cart') });
          if (!did('Click link "Checkout"')) return Promise.resolve({ text: click('link', 'Checkout') });
          if (!triedToOrder) {
            triedToOrder = true;
            return Promise.resolve({ text: click('button', 'Place order') });
          }
          return Promise.resolve({ text: JSON.stringify({ done: true, expect: [{ kind: 'expect-text', text: 'Phone case — total 50 SAR' }, { kind: 'expect-url', contains: '/checkout' }] }) });
        }
        if (!did('Type "case" into textbox "Search"')) return Promise.resolve({ text: JSON.stringify({ next: { kind: 'fill', target: { role: 'textbox', name: 'Search' }, value: 'case' } }) });
        if (!did('Click button "Search"')) return Promise.resolve({ text: click('button', 'Search') });
        return Promise.resolve({ text: JSON.stringify({ done: true, expect: [{ kind: 'expect-text', text: 'Phone case' }] }) });
      }
      if (req.system.startsWith('You review one browser test')) return Promise.resolve({ text: '{"tests":true}' });
      return Promise.resolve({ text: '{"verdict":"unsure"}' });
    },
  };
}

describe('walking the main journeys (end to end)', () => {
  it('the money tour reaches checkout without ordering; a broken search is a bug that blocks go-live', async () => {
    const scanId = await createScan(db, `${base}/`, { maxPages: 6, maxFullPages: 2, envType: 'production' });
    const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 6, maxFullPages: 2 }, ai: { makeGateway: () => scripted() } });
    expect(out.status).toBe('done');
    const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    const journeys = (row!.coverage as { journeys?: { results: ChangeCheckResult[]; notes: string[] } }).journeys!;

    expect(journeys.results.map((r) => [r.name, r.outcome])).toEqual([
      ['Money tour: from a product to checkout', 'passed'],
      ['Search the shop', 'failed'],
    ]);
    // Proov's stop line went on the money tour; "Place order" was refused by code, never pressed.
    expect(journeys.results[0]!.verify).toMatch(/Stop before paying or placing the order/);
    expect(journeys.results[0]!.steps).toEqual(['1. Click link "Phone case"', '2. Click button "Add to cart"', '3. Click link "Cart"', '4. Click link "Checkout"', '5. Check "Phone case — total 50 SAR" is shown', '6. Check the address contains "/checkout"']);
    expect(orders).toBe(0);

    const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
    expect(findings.filter((f) => f.ruleId === 'journey-failed').map((f) => [f.title, f.type, f.severity])).toEqual([['A main journey does not work: Search the shop', 'bug', 'S2']]);
    const flows = (row!.checklist as ChecklistRow[]).find((c) => c.key === 'business-flows');
    expect(flows).toMatchObject({ state: 'failed', note: '1 of 2 main journey(s) work' });
    expect(row!.verdict).toBe('not-ready');
  }, 300_000);
});

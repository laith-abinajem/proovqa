// End to end: recorded flows in a scan. A shop's "add to cart" journey is saved as a flow; a scan
// replays it (passes); the button disappears and the next scan reports the flow as a confirmed
// bug at that step; a flow whose step needs the site to save something is "stopped" — not a
// bug — when the scan may not send test data. Needs Postgres (proov_test) and Chromium.

import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listFlows, saveFlow } from './flows.js';
import { createScan } from './project.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-flows-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
let server: Server;
let base = '';
let broken = false;
const writes: string[] = [];

const doc = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta name="description" content="Flows test"></head><body><nav><a href="/">Home</a> <a href="/shop">Shop</a></nav><main><h1>${title}</h1>${body}</main></body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(s);
    if (req.method !== 'GET') {
      writes.push(req.url ?? '');
      return res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    }
    switch (req.url) {
      case '/':
        return html(doc('Home', '<p>Welcome</p>'));
      case '/shop':
        return html(
          doc(
            'Shop',
            `<p>Mug — 10 JOD</p>${broken ? '' : '<button id="view">View basket</button> <button id="add">Add to cart</button>'}<p id="msg" role="status"></p>
            <script>const v = document.getElementById('view'); if (v) v.onclick = () => (document.getElementById('msg').textContent = 'Your basket is empty');
            const a = document.getElementById('add'); if (a) a.onclick = async () => { try { const r = await fetch('/api/cart', { method: 'POST' }); document.getElementById('msg').textContent = r.ok ? 'Added to cart' : 'Could not add'; } catch { document.getElementById('msg').textContent = 'Could not add'; } };</script>`,
          ),
        );
      case '/offer':
        // The button exists on a computer only: on a phone the flow cannot take its first step.
        return html(
          doc(
            'Offer',
            `<style>@media (max-width:600px){#show{display:none}}</style><button id="show">Show offer</button><p id="o" role="status"></p><script>document.getElementById('show').onclick = () => (document.getElementById('o').textContent = '20% off mugs');</script>`,
          ),
        );
      default:
        return res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await freshSite(db, base);
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

const scan = async (submitForms: boolean) => {
  const scanId = await createScan(db, `${base}/`, { maxPages: 4, maxFullPages: 2, envType: 'production', ...(submitForms ? { submitForms: true } : {}) });
  const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 4, maxFullPages: 2 } });
  expect(out.status).toBe('done');
  const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
  const cov = row!.coverage as { flows?: { name: string; outcome: string; at?: number; message?: string }[]; notCovered: string[] };
  return { scanId, projectId: row!.projectId, findings, cov };
};

describe('recorded flows in a scan (end to end)', () => {
  it('replays every saved flow: passes, then fails as a confirmed bug when the button is gone, and stops — not fails — without permission to save', async () => {
    broken = false;
    const first = await scan(false);
    await db.delete(schema.flows).where(eq(schema.flows.projectId, first.projectId));
    const target = (name: string) => ({ role: 'button', name, css: name === 'Add to cart' ? '#add' : '#view' });
    await saveFlow(db, first.projectId, { name: 'Look at the basket', startUrl: `${base}/shop`, steps: [{ kind: 'click', target: target('View basket') }, { kind: 'expect-text', text: 'Your basket is empty' }] });
    await saveFlow(db, first.projectId, { name: 'Buy a mug', startUrl: `${base}/shop`, steps: [{ kind: 'click', target: target('Add to cart') }, { kind: 'expect-text', text: 'Added to cart' }] });
    await saveFlow(db, first.projectId, { name: 'See the offer', startUrl: `${base}/offer`, steps: [{ kind: 'click', target: { role: 'button', name: 'Show offer', css: '#show' } }, { kind: 'expect-text', text: '20% off mugs' }] });

    // Without permission to send test data: the basket flow passes; the cart flow cannot save,
    // so it stops (a note), and nothing reached the server.
    writes.length = 0;
    const ok = await scan(false);
    expect(writes).toEqual([]);
    expect(ok.cov.flows?.map((f) => [f.name, f.outcome])).toEqual(
      expect.arrayContaining([
        ['Look at the basket', 'passed'],
        ['Buy a mug', 'stopped'],
      ]),
    );
    expect(ok.findings.filter((f) => f.ruleId === 'flow-failed')).toEqual([]);
    // On a phone (never writing): the basket flow runs; the offer's button is not there — for a
    // person to review (the flow was recorded on a computer), seen twice.
    const onPhone = ok.findings.filter((f) => f.ruleId === 'mobile-flow-fails');
    expect(onPhone.map((f) => [f.title, f.type, f.reproductions])).toEqual([['Recorded flow "See the offer" stops on a phone at step 1: Click button "Show offer"', 'needs-review', 2]]);
    expect((ok.cov as { phone?: { flows?: { replayed: number; failed: number } } }).phone?.flows).toEqual({ replayed: 2, failed: 1 });
    expect(ok.cov.notCovered.some((n) => n.startsWith('Flow "Buy a mug" stopped at step 2'))).toBe(true);

    // With permission, the cart flow passes too.
    const sent = await scan(true);
    expect(sent.cov.flows?.find((f) => f.name === 'Buy a mug')?.outcome).toBe('passed');
    expect(writes).toContain('/api/cart');

    // The buttons are gone: both flows fail at their first step, confirmed on a second replay.
    broken = true;
    const bad = await scan(false);
    const failed = bad.findings.filter((f) => f.ruleId === 'flow-failed');
    expect(failed.map((f) => f.title).sort()).toEqual([
      'Recorded flow "Buy a mug" fails at step 1: Click button "Add to cart"',
      'Recorded flow "Look at the basket" fails at step 1: Click button "View basket"',
    ]);
    expect(failed.every((f) => f.type === 'bug' && f.severity === 'S2' && f.reproductions === 2)).toBe(true);
    const saved = await listFlows(db, bad.projectId);
    // The two whose buttons went are saved as failed; the offer page did not change.
    expect(saved.map((f) => [f.name, f.lastResult?.outcome]).sort()).toEqual([
      ['Buy a mug', 'failed'],
      ['Look at the basket', 'failed'],
      ['See the offer', 'passed'],
    ]);
    broken = false;
  }, 400_000);
});

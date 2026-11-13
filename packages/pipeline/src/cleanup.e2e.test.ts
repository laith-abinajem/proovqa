// End to end: deleting the test records a scan's forms created. The site has a customer
// dialog whose API answers with the new id (deletable), a contact form (a message: no address),
// a notes form that redirects to the notes list (a list, never deleted) and a ticket form whose
// record, read back, does not show what Proov entered (kept, to be safe). Needs Postgres
// (proov_test) and Chromium.

import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupScan } from './cleanup.js';
import type { FormReport } from './forms.js';
import { createScan } from './project.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-cleanup-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
const customers = new Map<number, string>();
const tickets = new Map<number, string>();
const writes: string[] = [];
let seq = 0;
let server: Server;
let base = '';

const doc = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="description" content="Cleanup test"></head><body><nav><a href="/">Home</a> <a href="/customers">Customers</a> <a href="/contact">Contact</a> <a href="/notes">Notes</a> <a href="/tickets">Tickets</a></nav><main>${body}</main></body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const send = (status: number, html: string, headers: Record<string, string> = {}) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers }).end(html);
    const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.method !== 'GET') writes.push(`${req.method} ${url.pathname}`);
      const m = /^\/api\/(customers|tickets)\/(\d+)$/.exec(url.pathname);
      if (m) {
        const store = m[1] === 'customers' ? customers : tickets;
        const id = Number(m[2]);
        if (!store.has(id)) return json(404, { error: 'not found' });
        if (req.method === 'DELETE') {
          store.delete(id);
          return res.writeHead(204).end();
        }
        // Tickets come back without what was entered (only a number and a status).
        return json(200, m[1] === 'customers' ? { id, name: store.get(id) } : { id, status: 'open' });
      }
      switch (`${req.method} ${url.pathname}`) {
        case 'GET /':
          return send(200, doc('Home', '<h1>Home</h1>'));
        case 'GET /customers':
          return send(
            200,
            doc('Customers', `<h1>Customers</h1><button id="add">Add customer</button><div id="dlg" role="dialog" hidden><label>Customer name * <input name="customer" required></label><button id="save">Save</button><p id="msg" role="status"></p></div>
            <script>document.getElementById('add').onclick = () => (document.getElementById('dlg').hidden = false);
            document.getElementById('save').onclick = async () => { const n = document.querySelector('[name=customer]'); if (!n.value.trim()) { n.setAttribute('aria-invalid', 'true'); return; } const r = await fetch('/api/customers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: n.value }) }); document.getElementById('msg').textContent = r.ok ? 'Customer saved' : 'Failed'; };</script>`),
          );
        case 'POST /api/customers': {
          const id = ++seq;
          customers.set(id, (JSON.parse(body || '{}') as { name?: string }).name ?? '');
          return json(201, { id });
        }
        case 'GET /tickets':
          return send(
            200,
            doc('Tickets', `<h1>Tickets</h1><label>Subject * <input name="subject" id="s" required></label><button id="open">Save</button><p id="m" role="status"></p>
            <script>document.getElementById('open').onclick = async () => { const s = document.getElementById('s'); if (!s.value.trim()) { s.setAttribute('aria-invalid', 'true'); return; } const r = await fetch('/api/tickets', { method: 'POST', body: s.value }); document.getElementById('m').textContent = r.ok ? 'Ticket opened' : 'Failed'; };</script>`),
          );
        case 'POST /api/tickets': {
          const id = ++seq;
          tickets.set(id, body);
          return json(201, { id });
        }
        case 'GET /contact':
          return send(200, doc('Contact', `<h1>Contact</h1><form method="post" action="/contact"><label>Name * <input name="name" required></label><label>Message * <textarea name="message" required></textarea></label><button>Send</button></form>`));
        case 'POST /contact':
          return send(200, doc('Thanks', '<p role="status">Thanks — we got it.</p>'));
        case 'GET /notes':
          return send(200, doc('Notes', `<h1>Notes</h1><form method="post" action="/notes/new"><label>Note * <input name="note" required></label><button>Add note</button></form>`));
        case 'POST /notes/new':
          // After saving, back to the list of notes.
          return send(303, '', { location: '/notes' });
        default:
          return send(404, doc('Not found', '<h1>Not found</h1>'));
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await freshSite(db, base);
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

describe('deleting test records (end to end)', () => {
  it('deletes only marked records with their own address; lists everything else with how to find it', async () => {
    const scanId = await createScan(db, `${base}/`, { maxPages: 8, maxFullPages: 6, envType: 'production', submitForms: true });
    const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 8, maxFullPages: 6 } });
    expect(out.status).toBe('done');
    expect(customers.size).toBeGreaterThanOrEqual(1);
    expect(tickets.size).toBeGreaterThanOrEqual(1);
    const createdCustomers = customers.size;

    writes.length = 0;
    const { summary, reports } = await cleanupScan(scanId, { db, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)' });
    // Every customer Proov made is gone; tickets stay (read back, they do not show Proov's data).
    expect(customers.size).toBe(0);
    expect(tickets.size).toBeGreaterThanOrEqual(1);
    expect(summary.deleted).toBe(createdCustomers);
    // The only writes were deletes of single customer records — never a list, never a ticket.
    expect(writes.length).toBe(createdCustomers);
    for (const w of writes) expect(w).toMatch(/^DELETE \/api\/customers\/\d+$/);

    const by = (path: string) => reports.find((r) => r.pageUrl === `${base}${path}`)!;
    expect(by('/customers').records!.every((x) => x.cleanup?.result === 'deleted')).toBe(true);
    expect(by('/tickets').records!.every((x) => x.cleanup?.result === 'kept' && x.cleanup.detail.includes('does not show what Proov entered'))).toBe(true);
    expect(by('/contact').records!.every((x) => x.cleanup?.result === 'kept' && x.cleanup.detail.includes('did not say where the record lives'))).toBe(true);
    expect(by('/notes').records!.length).toBeGreaterThan(0);
    expect(by('/notes').records!.every((x) => x.cleanup?.result === 'kept')).toBe(true);

    // Saved on the scan; a second run deletes nothing more and keeps the same answers.
    const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    expect((row!.coverage as { forms: { cleanup: { deleted: number } } }).forms.cleanup.deleted).toBe(createdCustomers);
    writes.length = 0;
    const again = await cleanupScan(scanId, { db, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)' });
    expect(writes).toEqual([]);
    expect(again.summary.deleted).toBe(createdCustomers);
    expect((again.reports as FormReport[]).length).toBe(reports.length);
  }, 400_000);
});

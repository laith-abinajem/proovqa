// End to end: the site's own API calls. A small site whose pages call a fast product list, a
// slow search, an account endpoint that leaks a password hash, and an order endpoint that
// fails with a stack trace. Two scans: the second sees the product list answer with a field
// gone and a type changed. The site also publishes an API description (/openapi.json) that says
// the account endpoint needs a login — it does not ask for one. Needs Postgres (proov_test) and
// Chromium.

import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ApiEndpoint } from '@proov/api-testing';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createScan } from './project.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-api-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
let server: Server;
let base = '';
let version = 1;

const PRODUCT = { type: 'object', required: ['id', 'name', 'price'], properties: { id: { type: 'integer' }, name: { type: 'string' }, price: { type: 'number' } } };
const SPEC = {
  openapi: '3.0.3',
  info: { title: 'Shop API', version: '1' },
  servers: [{ url: '/api' }],
  components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'sid' } } },
  paths: {
    '/products': { get: { responses: { '200': { content: { 'application/json': { schema: { type: 'array', items: PRODUCT } } } } } } },
    '/me': { get: { security: [{ session: [] }], responses: { '200': { description: 'The account' } } } },
    '/orders/{id}': { get: { parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' }, example: 41 }], responses: { '200': { description: 'An order' } } } },
  },
};

const doc = (title: string, body: string, script: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta name="description" content="API test"></head><body><nav><a href="/">Home</a> <a href="/search">Search</a> <a href="/account">Account</a></nav><main><h1>${title}</h1>${body}</main><script>${script}</script></body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(s);
    const path = (req.url ?? '/').split('?')[0];
    switch (path) {
      case '/openapi.json':
        return json(200, SPEC);
      case '/':
        return html(doc('Shop', '<p>Products</p>', "fetch('/api/products?page=1')"));
      case '/search':
        return html(doc('Search', '<p>Results</p>', "fetch('/api/search?q=a').then(() => fetch('/api/search?q=b'))"));
      case '/account':
        return html(doc('Account', '<p>Your orders</p>', "fetch('/api/me'); fetch('/api/orders/41')"));
      case '/api/products':
        return json(200, version === 1 ? [{ id: 1, name: 'Tint', price: 10, stock: 3 }] : [{ id: '1', name: 'Tint', stock: 3 }]);
      case '/api/search':
        return void setTimeout(() => json(200, { results: [] }), 1300);
      case '/api/me':
        return json(200, { id: 9, name: 'Proov Test', password_hash: '$2b$10$abcdefghijklmnopqrstuv' });
      case '/api/orders/41':
        return res.writeHead(500, { 'content-type': 'text/plain' }).end('Error: boom\n    at loadOrder (/srv/app/orders.js:12:7)');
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

const scan = async () => {
  const scanId = await createScan(db, `${base}/`, { maxPages: 5, maxFullPages: 3, envType: 'production' });
  const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 5, maxFullPages: 3 } });
  expect(out.status).toBe('done');
  const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
  return { api: (row!.coverage as { api: { calls: number; endpoints: ApiEndpoint[]; spec?: { url: string; operations: number; checked: number } } }).api, findings };
};

describe('API checks (end to end)', () => {
  it('lists every endpoint the pages called, reports slow, leaking and failing ones, and a changed answer on the next scan', async () => {
    version = 1;
    const first = await scan();
    const keys = first.api.endpoints.map((e) => `${e.method} ${e.path}`).sort();
    expect(keys).toEqual(['GET /api/me', 'GET /api/orders/:id', 'GET /api/products', 'GET /api/search']);
    const search = first.api.endpoints.find((e) => e.path === '/api/search')!;
    expect(search).toMatchObject({ calls: 2, query: ['q'], pages: [`${base}/search`] });
    expect(search.p95).toBeGreaterThan(1000);
    expect(first.api.endpoints.find((e) => e.path === '/api/products')!.shape).toMatchObject({ '[]': 'object', '[].price': 'number' });
    // The inventory never holds the leaked secret.
    expect(JSON.stringify(first.api)).not.toContain('password_hash');

    const rule = (r: string) => first.findings.filter((f) => f.ruleId === r);
    expect(rule('api-slow')).toEqual([expect.objectContaining({ type: 'observation', url: `${base}/search` })]);
    expect(rule('api-secret-fields')).toEqual([expect.objectContaining({ type: 'bug', severity: 'S2', category: 'security', url: `${base}/account` })]);
    expect(rule('api-error-details')).toEqual([expect.objectContaining({ category: 'security', url: `${base}/account` })]);
    expect(rule('api-contract-changed')).toEqual([]);
    // Held to its own API description: the account answers without the login it documents, the
    // order read fails twice; the product list matches.
    expect(first.api.spec).toMatchObject({ url: `${base}/openapi.json`, operations: 3, checked: 3 });
    expect(rule('api-auth-not-enforced')).toEqual([expect.objectContaining({ type: 'bug', severity: 'S2', category: 'security', title: '/me answers without a login that the API description requires' })]);
    expect(rule('api-auth-not-enforced')[0]!.actual).not.toContain('$2b$10$');
    expect(rule('api-spec-server-error')).toEqual([expect.objectContaining({ type: 'bug', title: '/orders/{id} fails with a server error', reproductions: 2 })]);
    expect(rule('api-spec-mismatch')).toEqual([]);
    // A confirmed bug carries a video and a Playwright trace of its page.
    const ev = await db.select().from(schema.evidence).where(eq(schema.evidence.findingId, rule('api-secret-fields')[0]!.id));
    expect(ev.map((e) => e.type)).toEqual(expect.arrayContaining(['video', 'trace']));
    const video = ev.find((e) => e.type === 'video')!;
    expect((await storage.get(video.objectKey))?.contentType).toBe('video/webm');

    version = 2;
    const second = await scan();
    const changed = second.findings.find((f) => f.ruleId === 'api-contract-changed');
    expect(changed).toMatchObject({ type: 'needs-review', title: 'API answer structure changed since the last scan: GET /api/products' });
    expect(changed!.actual).toContain('Fields gone: [].price.');
    expect(changed!.actual).toContain('[].id number → string');
    expect(second.findings.find((f) => f.ruleId === 'api-spec-mismatch')).toMatchObject({ title: '/products answers differently from its API description' });
    expect(second.findings.find((f) => f.ruleId === 'api-spec-mismatch')!.actual).toContain('first item: required field missing: price');
  }, 300_000);
});

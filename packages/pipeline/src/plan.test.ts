// The preview of a backend: an address with no page and an API that answers can be scanned.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { previewPlan } from './plan.js';

const start = (answer: (path: string) => { status: number; type: string; body: string }) =>
  new Promise<Server>((resolve) => {
    const server = createServer((req, res) => {
      const a = answer(new URL(req.url ?? '/', 'http://x').pathname);
      res.writeHead(a.status, { 'content-type': a.type }).end(a.body);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
const at = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}/`;
const preview = (s: Server) => previewPlan(at(s), { maxPages: 5, maxFullPages: 2, trustTargets: true, userAgent: 'ProovBot/0.1' });
const notFound = { status: 404, type: 'text/html', body: '<h1>Not found</h1>' };

let backend: Server;
let brokenSite: Server;

beforeAll(async () => {
  backend = await start((path) => (path === '/health' ? { status: 200, type: 'application/json', body: '{"ok":true}' } : notFound));
  brokenSite = await start(() => notFound);
});

afterAll(async () => {
  await Promise.all([backend, brokenSite].map((s) => new Promise((r) => s.close(r))));
});

describe('previewPlan', () => {
  it('a backend is no refusal: it says only its API will be tested', async () => {
    expect(await preview(backend)).toMatchObject({ ok: true, apiOnly: true, pages: [] });
  });

  it('an address with no page and no API is still nothing to test', async () => {
    const plan = await preview(brokenSite);
    expect(plan.apiOnly).toBeUndefined();
    expect(plan.pages.every((p) => p.pass === 'not-testable')).toBe(true);
  });
});

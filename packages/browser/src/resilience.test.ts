import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkResilience } from './resilience.js';
import { BrowserSession } from './session.js';

let server: Server;
let base = '';
let other = '';
const session = new BrowserSession();
const page = (head: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title>${head}</head><body>${body}</body></html>`;
const LINKS = Array.from({ length: 6 }, (_, i) => `<a href="/p${i}">Product number ${i} with a long description</a>`).join(' ');

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html' }).end(s);
    const js = (s: string) => res.writeHead(200, { 'content-type': 'text/javascript' }).end(s);
    switch (req.url) {
      case '/app':
        // Everything on the page is drawn by a script from another host (a CDN).
        return html(page('', `<div id="root"></div><script src="${other}/render.js"></script>`));
      case '/render.js':
        return js(`document.getElementById('root').innerHTML = ${JSON.stringify(`<h1>Our shop</h1><p>Hand-made products, shipped across the Gulf every week.</p>${LINKS}`)};`);
      case '/static':
        // The content is in the page; the third party only counts visits.
        return html(page(`<script async src="${other}/stats.js"></script>`, `<h1>Our shop</h1><p>Hand-made products, shipped across the Gulf every week.</p>${LINKS}`));
      case '/blocking':
        return html(page(`<script src="${other}/stats.js"></script>`, `<h1>Our shop</h1><p>Hand-made products, shipped across the Gulf every week.</p>${LINKS}`));
      case '/stats.js':
        return js('window.counted = true;');
      default:
        return html(page('', '<h1>Other</h1>'));
    }
  });
  // No host: both IPv4 and IPv6, so "localhost" works — another host for the page at 127.0.0.1.
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}`;
  other = `http://localhost:${port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('checkResilience', () => {
  it('a page drawn by a third-party script stops working when that host is down', async () => {
    const r = await checkResilience(session, `${base}/app`, { allowPrivate: true });
    expect(r.hosts).toEqual([{ host: 'localhost', held: false }]);
    expect(r.candidates).toEqual([expect.objectContaining({ ruleId: 'functional-breaks-without-third-party', needsReview: true, title: 'The page stops working when localhost does not load' })]);
  }, 60_000);

  it('a page that only counts visits with a third party holds up without it', async () => {
    const r = await checkResilience(session, `${base}/static`, { allowPrivate: true });
    expect(r).toEqual({ hosts: [{ host: 'localhost', held: true }], candidates: [] });
  }, 60_000);

  it('a third-party script in the head without async or defer is noted', async () => {
    const r = await checkResilience(session, `${base}/blocking`, { allowPrivate: true });
    expect(r.candidates.map((c) => c.ruleId)).toEqual(['perf-third-party-render-blocking']);
    expect(r.candidates[0]!.detail).toContain('localhost');
  }, 60_000);
});

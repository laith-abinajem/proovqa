import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkConditions } from './conditions.js';
import { BrowserSession } from './session.js';

let server: Server;
let base = '';
const session = new BrowserSession();
const page = (head: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><meta name="viewport" content="width=device-width, initial-scale=1">${head}</head><body>${body}</body></html>`;
// A blocking 1.5 MB script before the main heading: about 8 s on 4G.
const BIG = `/*${'x'.repeat(1_500_000)}*/`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html' }).end(s);
    switch (req.url) {
      case '/dark':
        // Fine in light mode; in dark mode the note keeps a dark colour on a dark background.
        return html(
          page(
            '<style>body{background:#fff;color:#111;font:16px sans-serif} @media (prefers-color-scheme: dark){body{background:#111;color:#eee}.note{color:#333}}</style>',
            '<h1>Shop</h1><p class="note">Free delivery over 50 JOD</p>',
          ),
        );
      case '/motion':
        return html(page('<style>@keyframes spin{to{transform:rotate(360deg)}} .spinner{width:40px;height:40px;background:#08c;animation:spin 2s linear infinite}</style>', '<h1>Loading</h1><div class="spinner"></div>'));
      case '/heavy':
        return html(page('<script src="/big.js"></script>', '<h1 style="font-size:48px">Welcome to the shop, everything is on sale today</h1>'));
      case '/big.js':
        return res.writeHead(200, { 'content-type': 'text/javascript' }).end(BIG);
      default:
        return html(page('<style>body{background:#fff;color:#111}</style>', '<h1>Plain page</h1><p>Nothing special.</p>'));
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('checkConditions', () => {
  it('a plain page: no dark mode, nothing moving, fast on 4G — no findings', async () => {
    const r = await checkConditions(session, `${base}/plain`, { allowPrivate: true });
    expect(r).toMatchObject({ candidates: [], darkMode: false, checkErrors: [] });
    expect(r.slowLcp).toBeLessThan(4000);
  }, 120_000);

  it('low contrast only in dark mode', async () => {
    const r = await checkConditions(session, `${base}/dark`, { allowPrivate: true });
    expect(r.darkMode).toBe(true);
    expect(r.candidates.map((c) => c.ruleId)).toEqual(['a11y-color-contrast-dark']);
    // axe names the element by its shortest unique selector: the page's only paragraph.
    expect(r.candidates[0]).toMatchObject({ locator: 'p', severity: 'S3' });
    expect(r.candidates[0]!.detail).toMatch(/^1 element\(s\) pass WCAG contrast in light mode/);
    expect(r.candidates[0]!.shot?.length).toBeGreaterThan(100);
  }, 120_000);

  it('an animation that ignores "reduce motion"', async () => {
    const r = await checkConditions(session, `${base}/motion`, { allowPrivate: true });
    expect(r.candidates).toEqual([expect.objectContaining({ ruleId: 'a11y-motion-ignores-reduce', observation: true, locator: 'div.spinner' })]);
  }, 120_000);

  it('main content late on a phone on 4G, measured twice', async () => {
    const r = await checkConditions(session, `${base}/heavy`, { allowPrivate: true });
    const slow = r.candidates.find((c) => c.ruleId === 'perf-lcp-slow-4g');
    expect(slow).toMatchObject({ reproductions: 2, viewport: 'mobile', category: 'performance' });
    expect(slow!.needsReview).toBeUndefined();
    expect(r.slowLcp).toBeGreaterThan(4000);
  }, 180_000);
});

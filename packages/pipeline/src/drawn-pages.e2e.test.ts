// Pages drawn by scripts (needs Chromium): their HTML holds no links, and a browser sees them.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { crawlSite } from '@proov/crawler';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crawlDrawn } from './drawn-pages.js';

const SHELL = `<!doctype html><html lang="en"><head><title>Shop</title></head><body><div id="root"></div><script>
const pages = { '/': 'Home', '/pricing': 'Pricing', '/about': 'About', '/contact': 'Contact' };
document.getElementById('root').innerHTML = '<nav>' + Object.entries(pages).map(([p, n]) => '<a href="' + p + '">' + n + '</a>').join(' ') + '</nav><h1>' + (pages[location.pathname] || 'Not found') + '</h1>';
</script></body></html>`;
const LINKED = `<!doctype html><html lang="en"><head><title>Blog</title></head><body><nav>${['/', '/a', '/b', '/c', '/d', '/e'].map((p) => `<a href="${p}">${p}</a>`).join(' ')}</nav><h1>Blog</h1></body></html>`;

let server: Server;
let base = '';
beforeAll(async () => {
  server = createServer((req, res) => {
    const linked = (req.url ?? '').startsWith('/blog');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(linked ? LINKED.replaceAll('href="/', 'href="/blog/') : SHELL);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

const paths = (c: { pages: { url: string }[] }) => c.pages.map((p) => new URL(p.url).pathname).sort();

describe('pages drawn by scripts', () => {
  it('a site whose HTML holds no links is crawled again in a browser, which finds its pages', async () => {
    const first = await crawlSite(`${base}/`, { maxPages: 10, sitemaps: false, fetchImpl: fetch });
    expect(paths(first)).toEqual(['/']);
    const drawn = await crawlDrawn(`${base}/`, first, { maxPages: 10, sitemaps: false, fetchImpl: fetch }, { allowPrivate: true });
    expect(drawn && paths(drawn)).toEqual(['/', '/about', '/contact', '/pricing']);
  }, 120_000);

  it('a site whose HTML already links its pages is left to the first crawl', async () => {
    const first = await crawlSite(`${base}/blog/`, { maxPages: 10, sitemaps: false, fetchImpl: fetch });
    expect(await crawlDrawn(`${base}/blog/`, first, { maxPages: 10, sitemaps: false, fetchImpl: fetch }, { allowPrivate: true })).toBeNull();
  }, 60_000);
});

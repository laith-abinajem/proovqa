import { describe, expect, it } from 'vitest';
import { crawlSite, isDisallowed, normalizeUrl, parseRobots, parseSitemap, routePattern, sameSite } from './index.js';

// A tiny fake website served by a fake fetch.
const SITE: Record<string, { status: number; body: string; ct?: string }> = {
  'https://shop.test/robots.txt': { status: 200, body: 'User-agent: *\nDisallow: /admin\nSitemap: https://shop.test/sitemap.xml', ct: 'text/plain' },
  'https://shop.test/sitemap.xml': {
    status: 200,
    body: '<urlset><url><loc>https://shop.test/about</loc></url><url><loc>https://shop.test/products/blue-shirt-001</loc></url></urlset>',
    ct: 'application/xml',
  },
  'https://shop.test/': {
    status: 200,
    body: `<html><head><title>Home</title></head><body>
      <a href="/about">About</a><a href="/products/blue-shirt-001?utm_source=x">Shirt</a>
      <a href="/products/red-shirt-002">Shirt 2</a><a href="/products/green-shirt-003">Shirt 3</a>
      <a href="/missing-page">Old link</a><a href="/admin">Admin</a>
      <a href="https://external.test/gone">Partner</a><a href="mailto:a@b.c">Mail</a></body></html>`,
  },
  'https://shop.test/about': { status: 200, body: '<html><head><title>About</title></head><body><p>About</p></body></html>' },
  'https://shop.test/products/blue-shirt-001': { status: 200, body: '<html><body><div class="p"><h1>Blue</h1></div></body></html>' },
  'https://shop.test/products/red-shirt-002': { status: 200, body: '<html><body><div class="p"><h1>Red</h1></div></body></html>' },
  'https://shop.test/products/green-shirt-003': { status: 200, body: '<html><body><div class="p"><h1>Green</h1></div></body></html>' },
  'https://shop.test/missing-page': { status: 404, body: '<html>Not found</html>' },
  'https://external.test/gone': { status: 404, body: '' },
};

const fakeFetch = (async (input: string | URL) => {
  const url = String(input);
  const hit = SITE[url] ?? { status: 404, body: 'nf' };
  const headers = new Map([['content-type', hit.ct ?? 'text/html; charset=utf-8']]);
  return {
    status: hit.status,
    url,
    headers: { forEach: (cb: (v: string, k: string) => void) => headers.forEach((v, k) => cb(v, k)) },
    text: async () => hit.body,
  };
}) as unknown as typeof fetch;

describe('url helpers', () => {
  it('normalises and strips tracking params + hashes', () => {
    expect(normalizeUrl('/a?utm_source=x&b=2#top', 'https://x.com/')).toBe('https://x.com/a?b=2');
    expect(normalizeUrl('mailto:a@b.c')).toBeNull();
    expect(normalizeUrl('javascript:void(0)')).toBeNull();
  });
  it('treats www and bare host as the same site', () => {
    expect(sameSite('https://www.x.com/a', 'https://x.com/b')).toBe(true);
    expect(sameSite('https://x.com', 'https://y.com')).toBe(false);
  });
  it('builds template route patterns', () => {
    expect(routePattern('https://x.com/products/blue-shirt-001')).toBe('/products/:slug');
    expect(routePattern('https://x.com/orders/42')).toBe('/orders/:id');
    expect(routePattern('https://x.com/about')).toBe('/about');
  });
  it('parses robots and sitemaps', () => {
    const r = parseRobots('User-agent: *\nDisallow: /\nSitemap: https://x.com/s.xml');
    expect(r.disallowAll).toBe(true);
    expect(r.blocksProov).toBe(false);
    expect(r.sitemaps).toEqual(['https://x.com/s.xml']);
    expect(parseSitemap('<sitemapindex><sitemap><loc>https://x.com/a.xml</loc></sitemap></sitemapindex>').sitemaps).toEqual([
      'https://x.com/a.xml',
    ]);
  });

  it('applies the ProovBot group over the * group, and honours a ProovBot opt-out', () => {
    const shared = parseRobots('User-agent: Googlebot\nUser-agent: *\nDisallow: /admin\n\nUser-agent: Bingbot\nDisallow: /');
    expect(shared.disallow).toEqual(['/admin']); // both agents in one group share its rules
    expect(shared.disallowAll).toBe(false);
    const ours = parseRobots('User-agent: *\nDisallow: /private\n\nUser-agent: ProovBot\nDisallow: /beta');
    expect(ours.disallow).toEqual(['/beta']);
    expect(parseRobots('User-agent: ProovBot\nDisallow: /').blocksProov).toBe(true);
    // narrower rules are obeyed even when * blocks everything
    const both = parseRobots('User-agent: *\nDisallow: /\nDisallow: /tmp');
    expect(isDisallowed('https://x.com/tmp/a', both)).toBe(true);
    expect(isDisallowed('https://x.com/about', both)).toBe(false);
  });
});

describe('crawlSite', () => {
  it('discovers pages from sitemap + links, finds broken links, respects robots, clusters templates', async () => {
    const r = await crawlSite('https://shop.test/', { fetchImpl: fakeFetch, maxPages: 20 });
    const urls = r.pages.map((p) => p.url);
    expect(urls).toContain('https://shop.test/about');
    expect(urls).toContain('https://shop.test/products/red-shirt-002');
    expect(r.skippedByRobots).toContain('https://shop.test/admin');
    expect(r.brokenInternal.map((b) => b.url)).toContain('https://shop.test/missing-page');
    expect(r.brokenInternal[0]?.foundOn).toContain('https://shop.test/');
    expect(r.brokenExternal.map((b) => b.url)).toContain('https://external.test/gone');
    // 3 product pages share one template: only 2 representatives
    const products = r.pages.filter((p) => p.pattern === '/products/:slug');
    expect(products.length).toBe(3);
    expect(products.filter((p) => p.representative).length).toBe(2);
    // home is critical and representative
    expect(r.pages.find((p) => p.url === 'https://shop.test/')?.representative).toBe(true);
  });
});

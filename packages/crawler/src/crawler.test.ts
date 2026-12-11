import { describe, expect, it } from 'vitest';
import { parse } from 'node-html-parser';
import { crawlSite, isDisallowed, linkWords, normalizeUrl, parseRobots, parseSitemap, routePattern, sameSite, siteLinks, type LinkWords } from './index.js';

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

describe('an address with #/ is a page of its own', () => {
  it('keeps a route and drops a place on the page', () => {
    expect(normalizeUrl('https://a.test/#/patients')).toBe('https://a.test/#/patients');
    expect(normalizeUrl('https://a.test/#!/patients')).toBe('https://a.test/#!/patients');
    expect(normalizeUrl('https://a.test/docs#intro')).toBe('https://a.test/docs');
    expect(normalizeUrl('#/patients', 'https://a.test/')).toBe('https://a.test/#/patients');
    expect(normalizeUrl('#top', 'https://a.test/')).toBeNull();
  });

  it('leaves out an email address Cloudflare hides, which the visitor\'s browser sees as mailto:', () => {
    expect(normalizeUrl('/cdn-cgi/l/email-protection#1c7a', 'https://a.test/contact')).toBeNull();
    expect(normalizeUrl('/cdn-cgi/trace', 'https://a.test/')).toBe('https://a.test/cdn-cgi/trace');
  });

  it('is its own kind of page, with ids as ids', () => {
    expect(routePattern('https://a.test/#/patients')).toBe('/#/patients');
    expect(routePattern('https://a.test/#/patients/12')).toBe('/#/patients/:id');
    expect(routePattern('https://a.test/portal#!/bills')).toBe('/portal#/bills');
    expect(routePattern('https://a.test/docs#intro')).toBe('/docs');
  });
});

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

  it('lists the crawlers a robots.txt shuts out entirely (own group, Disallow: /, no Allow)', () => {
    const r = parseRobots('User-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: ClaudeBot\nDisallow: /\nAllow: /blog\n\nUser-agent: *\nDisallow: /admin');
    expect(r.blockedAgents).toEqual(['gptbot', 'ccbot']);
    expect(r.disallowAll).toBe(false);
  });

  it('applies the ProovBot group over the * group, and honours a ProovBot opt-out', () => {
    const shared = parseRobots('User-agent: Googlebot\nUser-agent: *\nDisallow: /admin\n\nUser-agent: Bingbot\nDisallow: /');
    expect(shared.disallow).toEqual(['/admin']); // both agents in one group share its rules
    expect(shared.disallowAll).toBe(false);
    const ours = parseRobots('User-agent: *\nDisallow: /private\n\nUser-agent: ProovBot\nDisallow: /beta');
    expect(ours.disallow).toEqual(['/beta']);
    expect(parseRobots('User-agent: ProovBot\nDisallow: /').blocksProov).toBe(true);
    // RFC 9309: wildcards, $ anchors, longest match wins, Allow wins ties
    const shopify = parseRobots('User-agent: *\nAllow: /\nDisallow: /*/cart/\nDisallow: /checkout\nDisallow: /*/checkout\nDisallow: /search\nDisallow: /cdn/wpm/*.js\nDisallow: /*?*oseid=*');
    expect(isDisallowed('https://shop.com/', shopify)).toBe(false);
    expect(isDisallowed('https://shop.com/products/drill', shopify)).toBe(false);
    expect(isDisallowed('https://shop.com/collections/all', shopify)).toBe(false);
    expect(isDisallowed('https://shop.com/en/cart/x', shopify)).toBe(true);
    expect(isDisallowed('https://shop.com/checkout', shopify)).toBe(true);
    expect(isDisallowed('https://shop.com/cdn/wpm/abc.js', shopify)).toBe(true);
    expect(isDisallowed('https://shop.com/products/x?oseid=1', shopify)).toBe(true);
    const g = parseRobots('User-agent: *\nAllow: /folder\nDisallow: /folder\nAllow: /page\nDisallow: /*.htm\nDisallow: /*.php$');
    expect(isDisallowed('https://x.com/folder/page', g)).toBe(false); // tie → allow
    expect(isDisallowed('https://x.com/page.htm', g)).toBe(true); // /*.htm (6) beats /page (5)
    expect(isDisallowed('https://x.com/index.php', g)).toBe(true);
    expect(isDisallowed('https://x.com/index.php?x=1', g)).toBe(false); // $ anchors the end
    // a ProovBot group is obeyed in full, including a blanket rule with exceptions
    const own = parseRobots('User-agent: ProovBot\nDisallow: /\nAllow: /public');
    expect(own.blocksProov).toBe(false);
    expect(isDisallowed('https://x.com/public/a', own)).toBe(false);
    expect(isDisallowed('https://x.com/private', own)).toBe(true);
    // narrower rules are obeyed even when * blocks everything
    const both = parseRobots('User-agent: *\nDisallow: /\nDisallow: /tmp');
    expect(isDisallowed('https://x.com/tmp/a', both)).toBe(true);
    expect(isDisallowed('https://x.com/about', both)).toBe(false);
  });
});

describe('crawlSite', () => {
  it('stops between batches when asked, with what it has so far', async () => {
    let asked = 0;
    const r = await crawlSite('https://shop.test/', { fetchImpl: fakeFetch, maxPages: 20, shouldStop: () => asked++ >= 1 });
    expect(r.pages.map((p) => p.url)).toEqual(['https://shop.test/']);
  });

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

describe('crawlSite under a page cap', () => {
  // A Shopify-like store: the sitemap lists 60 products first; the nav links the other page kinds.
  const products = Array.from({ length: 60 }, (_, i) => `https://store.test/products/item-${i}-tool`);
  const html = (body: string) => `<html><head><title>t</title></head><body>${body}</body></html>`;
  const routes: Record<string, { status: number; type: string; body: string }> = {
    'https://store.test/robots.txt': { status: 200, type: 'text/plain', body: 'User-agent: *\nAllow: /\nDisallow: /*/cart/\nSitemap: https://store.test/sitemap.xml' },
    'https://store.test/sitemap.xml': { status: 200, type: 'application/xml', body: `<urlset>${products.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>` },
    'https://store.test/': {
      status: 200,
      type: 'text/html',
      body: html('<a href="/collections/all">Shop</a><a href="/pages/contact">Contact</a><a href="/cart">Cart</a><a href="/blogs/news">Blog</a><a href="/agents.md">Agents</a>'),
    },
    'https://store.test/agents.md': { status: 200, type: 'text/markdown', body: '# agents' },
  };
  const fetchImpl = (async (url: string) => {
    const r = routes[url] ?? { status: 200, type: 'text/html', body: html('<p>page</p>') };
    return new Response(r.body, { status: r.status, headers: { 'content-type': r.type } });
  }) as unknown as typeof fetch;

  it('tests every kind of page before a second page of the same kind, and skips non-pages', async () => {
    const r = await crawlSite('https://store.test/', { fetchImpl, maxPages: 8, maxExternalChecks: 0 });
    const urls = r.pages.map((p) => p.url);
    for (const u of ['https://store.test/', 'https://store.test/collections/all', 'https://store.test/pages/contact', 'https://store.test/cart', 'https://store.test/blogs/news']) {
      expect(urls).toContain(u);
    }
    expect(urls.filter((u) => u.includes('/products/')).length).toBeLessThanOrEqual(3);
    expect(urls).not.toContain('https://store.test/agents.md');
    expect(r.nonHtml).toBe(1);
    expect(r.capped).toBe(true);
  });

  it('a JSON answer its server labels as HTML is data, not a page to test', async () => {
    const labelled = (async (url: string) =>
      url.endsWith('/api/productsList')
        ? new Response('{"responseCode": 200, "products": [{"id": 1, "name": "Blue Top"}]}', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
        : new Response(html('<a href="/api/productsList">API</a><a href="/about">About</a>'), { status: 200, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
    const r = await crawlSite('https://store.test/', { fetchImpl: labelled, maxPages: 5, maxExternalChecks: 0, sitemaps: false });
    expect(r.pages.map((p) => p.url).sort()).toEqual(['https://store.test/', 'https://store.test/about']);
    expect(r.nonHtml).toBe(1);
  });

  it('explains why the start page gave nothing to test', async () => {
    const blocked = (async () => new Response('denied', { status: 403, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch;
    const r = await crawlSite('https://store.test/', { fetchImpl: blocked, maxPages: 3, maxExternalChecks: 0 });
    expect(r.startProblem).toBe('the start page answered HTTP 403');
    expect(r.startIsApi).toBeUndefined();
  });

  const backend = (answers: Record<string, { status: number; type: string }>, asked: string[] = []) =>
    (async (url: string) => {
      const u = new URL(url);
      asked.push(u.pathname);
      const a = answers[u.pathname];
      return a ? new Response('{}', { status: a.status, headers: { 'content-type': a.type } }) : new Response('<h1>Not found</h1>', { status: 404, headers: { 'content-type': 'text/html' } });
    }) as unknown as typeof fetch;

  it('a home address with no page, and an API behind it, is a backend', async () => {
    const r = await crawlSite('https://api.test/', { fetchImpl: backend({ '/health': { status: 200, type: 'application/json' } }), maxPages: 3, maxExternalChecks: 0 });
    expect(r).toMatchObject({ startIsApi: true, startApi: '/health', pages: [] });
  });

  it('a GraphQL address that refuses a GET still says it is there, whatever it answers it with', async () => {
    const r = await crawlSite('https://api.test/', { fetchImpl: backend({ '/graphql': { status: 400, type: 'text/plain' } }), maxPages: 3, maxExternalChecks: 0 });
    expect(r).toMatchObject({ startIsApi: true, startApi: '/graphql', pages: [] });
  });

  it('a JSON "not found" is not an API, and a one-page scan of a missing page is not a backend', async () => {
    const jsonEverywhere = (async () => new Response('{"error":"not found"}', { status: 404, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    const allJson = await crawlSite('https://site.test/', { fetchImpl: jsonEverywhere, maxPages: 3, maxExternalChecks: 0 });
    expect(allJson.startApi).toBeUndefined();
    // A home that answers JSON is a backend whatever its status: no website does that.
    expect(allJson).toMatchObject({ startIsApi: true, pages: [] });
    const onePage = await crawlSite('https://site.test/gone', { fetchImpl: backend({ '/health': { status: 200, type: 'application/json' } }), maxPages: 1, maxExternalChecks: 0 });
    expect(onePage.startIsApi).toBeUndefined();
    expect(onePage.pages).toHaveLength(1);
    const deep = await crawlSite('https://site.test/gone', { fetchImpl: backend({ '/health': { status: 200, type: 'application/json' } }), maxPages: 3, maxExternalChecks: 0 });
    expect(deep.startIsApi).toBeUndefined();
  });

  it('a home that is simply missing stays a missing home, and a working home is not asked about an API', async () => {
    const missing = await crawlSite('https://site.test/', { fetchImpl: backend({}), maxPages: 3, maxExternalChecks: 0 });
    expect(missing.startIsApi).toBeUndefined();
    expect(missing.startProblem).toBe('the start page answered HTTP 404');
    const asked: string[] = [];
    await crawlSite('https://site.test/', { fetchImpl: backend({ '/': { status: 200, type: 'text/html' } }, asked), maxPages: 3, maxExternalChecks: 0 });
    expect(asked).not.toContain('/health');
  });

  it('a broken home on a site with other pages stays a broken home, whatever its API answers', async () => {
    const site = (async (url: string) => {
      const path = new URL(url).pathname;
      if (path === '/sitemap.xml') return new Response('<urlset><url><loc>https://site.test/about</loc></url></urlset>', { status: 200, headers: { 'content-type': 'application/xml' } });
      if (path === '/about') return new Response('<h1>About</h1>', { status: 200, headers: { 'content-type': 'text/html' } });
      if (path === '/api') return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
      return new Response('<h1>Not found</h1>', { status: 404, headers: { 'content-type': 'text/html' } });
    }) as unknown as typeof fetch;
    const r = await crawlSite('https://site.test/', { fetchImpl: site, maxPages: 5, maxExternalChecks: 0 });
    expect(r.startIsApi).toBeUndefined();
    expect(r.pages.map((p) => new URL(p.url).pathname).sort()).toEqual(['/', '/about']);
    expect(r.brokenInternal.map((b) => b.status)).toEqual([404]);
  });
});

describe('a server error', () => {
  it('counts as a broken link only when the page fails again a moment later', async () => {
    let flaky = 0;
    const site = (async (url: string) => {
      const path = new URL(url).pathname;
      const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });
      if (path === '/') return html('<a href="/busy">Busy</a> <a href="/down">Down</a>');
      if (path === '/busy') return flaky++ === 0 ? html('<h1>Server Error</h1>', 500) : html('<h1>About</h1>');
      if (path === '/down') return html('<h1>Server Error</h1>', 500);
      return html('<h1>Not found</h1>', 404);
    }) as unknown as typeof fetch;
    const r = await crawlSite('https://site.test/', { fetchImpl: site, maxPages: 5, maxExternalChecks: 0, recheckAfterMs: 1 });
    expect(r.brokenInternal.map((b) => [new URL(b.url).pathname, b.status])).toEqual([['/down', 500]]);
  });
});

describe('logged-in discovery options', () => {
  // The account area exists only behind the login; pages come from a "browser" (fetchPage).
  const AREA: Record<string, string> = {
    'https://shop.test/account': '<html><body><a href="/account/orders">Orders</a><a href="/orders/7/cancel">Cancel order</a><a href="/logout">Log out</a><a href="/about">About</a></body></html>',
    'https://shop.test/account/orders': '<html><body><a href="/account/orders/7">Order 7</a></body></html>',
    'https://shop.test/account/orders/7': '<html><body><h1>Order 7</h1></body></html>',
    'https://shop.test/about': '<html><body>About</body></html>',
  };
  const opened: string[] = [];
  const fetchPage = async (url: string) => {
    opened.push(url);
    const body = AREA[url];
    return body
      ? { status: 200, finalUrl: url, contentType: 'text/html', body, headers: { 'content-type': 'text/html' } }
      : { status: 404, finalUrl: url, contentType: 'text/html', body: '<html>nf</html>', headers: {} };
  };

  it('loads pages through fetchPage, never opens refused links, and takes preferred pages first', async () => {
    const r = await crawlSite('https://shop.test/account', {
      fetchImpl: fakeFetch,
      fetchPage,
      sitemaps: false,
      maxExternalChecks: 0,
      maxPages: 3,
      concurrency: 1, // one page at a time, so the order is exact
      skipUrl: (u) => (/logout|cancel/.test(u) ? 'unsafe while logged in' : null),
      prefer: (u) => u.includes('/account'),
    });
    expect(opened).not.toContain('https://shop.test/logout');
    expect(opened).not.toContain('https://shop.test/orders/7/cancel');
    expect(r.skipped.map((s) => s.url).sort()).toEqual(['https://shop.test/logout', 'https://shop.test/orders/7/cancel']);
    // With 3 pages allowed, the account pages win over the public /about page found first.
    expect(r.pages.map((p) => p.url)).toEqual(['https://shop.test/account', 'https://shop.test/account/orders', 'https://shop.test/account/orders/7']);
    expect(r.sitemapUrls).toBe(0);
  });
});

describe('links named after another place', () => {
  // Inside "Beta": the switcher links to Acme, and a plain "Overview" link reaches an Acme page first.
  const ORG: Record<string, string> = {
    'https://app.test/beta': '<html><body><a href="/beta/clients">Clients</a><a href="/beta">Beta</a><a href="/acme/home"><span>AC</span><span>Acme</span></a><a href="/beta" aria-label="Acme">x</a></body></html>',
    'https://app.test/beta/clients': '<html><body><a href="/acme/overview">Overview</a><a href="/beta/clients/9">Client 9</a></body></html>',
    'https://app.test/acme/overview': '<html><body><a href="/acme/clients">Clients</a></body></html>',
    'https://app.test/acme/clients': '<html><body><a href="/acme/overview" title="Acme">Back</a></body></html>',
    'https://app.test/beta/clients/9': '<html><body><a href="/beta/clients">Clients</a></body></html>',
  };
  const fetchPageOf = (opened: string[]) => async (url: string) => {
    opened.push(url);
    const body = ORG[url];
    return body
      ? { status: 200, finalUrl: url, contentType: 'text/html', body, headers: { 'content-type': 'text/html' } }
      : { status: 404, finalUrl: url, contentType: 'text/html', body: '<html>nf</html>', headers: {} };
  };
  const names = (says: LinkWords) => [says.text, says.joined, says.label ?? '', ...says.more];
  const skipLink = (_u: string, says: LinkWords) => (names(says).some((w) => /(^| )Acme$/.test(w)) ? 'leads to "Acme"' : null);

  it('never opens a link that names another place, and leaves out a page such a link names after it was opened, with what was found through it', async () => {
    const opened: string[] = [];
    const r = await crawlSite('https://app.test/beta', { fetchImpl: fakeFetch, fetchPage: fetchPageOf(opened), sitemaps: false, maxExternalChecks: 0, concurrency: 1, skipLink });
    expect(opened).not.toContain('https://app.test/acme/home');
    // Reached by "Overview" before any link named it, then named "Acme" on a page found through it.
    expect(opened).toContain('https://app.test/acme/overview');
    expect(r.pages.map((p) => p.url).sort()).toEqual(['https://app.test/beta', 'https://app.test/beta/clients', 'https://app.test/beta/clients/9']);
    expect(r.namedAway.sort((a, b) => a.url.localeCompare(b.url))).toEqual([
      { url: 'https://app.test/acme/clients', reason: 'was found through https://app.test/acme/overview, which leads to "Acme"', opened: true },
      { url: 'https://app.test/acme/home', reason: 'leads to "Acme"', opened: false },
      { url: 'https://app.test/acme/overview', reason: 'leads to "Acme"', opened: true },
    ]);
    // Not a link that logs out or changes data, and a link back to the start names nothing by its address.
    expect(r.skipped).toEqual([]);
  });

  it('without the rule every link is followed', async () => {
    const r = await crawlSite('https://app.test/beta', { fetchImpl: fakeFetch, fetchPage: fetchPageOf([]), sitemaps: false, maxExternalChecks: 0, concurrency: 1 });
    expect(r.pages.map((p) => p.url)).toContain('https://app.test/acme/home');
  });

  it('reads everything that describes a link, as a press is described: label, words apart and together, tooltip, inner labels', () => {
    const page = parse('<p id="n1">Beta</p><p id="n2">Foods</p><a href="/x" aria-label="Open" aria-labelledby="n1 n2" title="Acme"><img alt="logo"><span>PG</span><span>Plan  Test</span><span role="img" aria-label="Gamma"></span></a>');
    expect(linkWords(page.querySelector('a')!, page)).toEqual({ label: 'Open Beta Foods', text: 'logo PG Plan Test', joined: 'PGPlan Test', more: ['Gamma', 'Acme'] });
  });
});

describe('page cap', () => {
  it('two links to the same page (a redirect) are not a reached cap', async () => {
    const site: Record<string, { status: number; body?: string; location?: string }> = {
      'https://cap.test/': { status: 200, body: '<html><body><a href="/login">Log in</a><a href="/account">Account</a></body></html>' },
      'https://cap.test/login': { status: 200, body: '<html><body><form><input type="password"></form></body></html>' },
      'https://cap.test/account': { status: 200, body: '<html><body><form><input type="password"></form></body></html>' },
    };
    // /account answers with the login page (as after a redirect): same final URL as /login.
    const f = (async (input: string | URL) => {
      const url = String(input);
      const hit = site[url] ?? { status: 404, body: 'nf' };
      const finalUrl = url.endsWith('/account') ? 'https://cap.test/login' : url;
      const headers = new Map([['content-type', 'text/html']]);
      return { status: hit.status, url: finalUrl, headers: { forEach: (cb: (v: string, k: string) => void) => headers.forEach((v, k) => cb(v, k)) }, text: async () => hit.body ?? '' };
    }) as unknown as typeof fetch;
    const r = await crawlSite('https://cap.test/', { fetchImpl: f, maxPages: 20, sitemaps: false, maxExternalChecks: 0 });
    expect(r.pages).toHaveLength(2);
    expect(r.capped).toBe(false);
    expect(r.notOpened).toBe(0);

    const small = await crawlSite('https://cap.test/', { fetchImpl: f, maxPages: 1, sitemaps: false, maxExternalChecks: 0 });
    expect(small.capped).toBe(true);
    expect(small.notOpened).toBe(2);
  });
});

describe('the site\'s own links in a page', () => {
  it('are its pages, each once, without other sites, scripts or pictures', () => {
    const html = '<a href="/a">A</a><a href="/a#top">A again</a><a href="https://other.test/x">X</a><a href="/logo.png">Logo</a><a href="b">B</a>';
    expect(siteLinks(html, 'https://shop.test/dir/', 'https://shop.test/').sort()).toEqual(['https://shop.test/a', 'https://shop.test/dir/b']);
  });
});

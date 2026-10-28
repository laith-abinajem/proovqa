// Crawler — builds the page inventory for a site (no browser needed for discovery):
//   robots.txt -> sitemaps -> start page -> BFS over same-site links (depth + page caps)
// Every discovered internal URL gets a status (so broken internal links are found), external
// links are checked with a polite HEAD/GET sample, pages are clustered by template, and
// representatives + critical pages are picked for deep (browser) testing.

import { parse } from 'node-html-parser';
import { isAsset, isCriticalPath, normalizeUrl, routePattern, sameSite, skeletonHash } from './urls.js';
import { isDisallowed, parseRobots, parseSitemap, type Robots } from './robots.js';

export * from './urls.js';
export * from './robots.js';

export interface CrawledPage {
  url: string;
  finalUrl: string;
  status: number;
  contentType: string;
  html: string | null;
  headers: Record<string, string>;
  depth: number;
  foundBy: 'start' | 'sitemap' | 'link';
  title: string | null;
  links: string[];
  pattern: string;
  skeleton: string;
  representative: boolean;
  critical: boolean;
  error?: string;
}

export interface LinkIssue {
  url: string;
  status: number;
  foundOn: string[];
}

export interface CrawlResult {
  start: string;
  pages: CrawledPage[];
  brokenInternal: LinkIssue[];
  brokenExternal: LinkIssue[];
  externalChecked: number;
  robots: Robots;
  sitemapUrls: number;
  skippedByRobots: string[];
  capped: boolean; // true if more pages exist than the cap
  discoveredTotal: number;
}

export interface CrawlOptions {
  maxPages?: number;
  maxDepth?: number;
  concurrency?: number;
  maxExternalChecks?: number;
  representativesPerTemplate?: number;
  userAgent?: string;
  fetchImpl?: typeof fetch;
  onProgress?: (done: number, total: number, url: string) => void;
}

interface Fetched {
  status: number;
  finalUrl: string;
  contentType: string;
  body: string | null;
  headers: Record<string, string>;
  error?: string;
}

async function get(url: string, f: typeof fetch, ua: string, wantBody = true): Promise<Fetched> {
  try {
    const res = await f(url, {
      redirect: 'follow',
      headers: { 'user-agent': ua, accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
      signal: AbortSignal.timeout(20_000),
    });
    const headers: Record<string, string> = {};
    res.headers?.forEach?.((v: string, k: string) => (headers[k] = v));
    const ct = headers['content-type'] ?? '';
    const body = wantBody && /html|xml|text\/plain/i.test(ct || 'text/html') ? (await res.text()).slice(0, 3_000_000) : null;
    return { status: res.status, finalUrl: res.url || url, contentType: ct, body, headers };
  } catch (e) {
    return { status: 0, finalUrl: url, contentType: '', body: null, headers: {}, error: (e as Error).message };
  }
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++]!;
      await fn(item);
    }
  });
  await Promise.all(workers);
}

export async function crawlSite(startUrl: string, opts: CrawlOptions = {}): Promise<CrawlResult> {
  const maxPages = opts.maxPages ?? 40;
  const maxDepth = opts.maxDepth ?? 3;
  const conc = opts.concurrency ?? 4;
  const ua = opts.userAgent ?? 'ProovBot/0.1 (+https://proovqa.com/bot)';
  const f = opts.fetchImpl ?? fetch;
  const start = normalizeUrl(startUrl) ?? startUrl;
  const origin = new URL(start).origin;

  // robots + sitemaps
  const robotsRes = await get(origin + '/robots.txt', f, ua);
  const robots: Robots =
    robotsRes.status === 200 && robotsRes.body && !/<html/i.test(robotsRes.body)
      ? parseRobots(robotsRes.body)
      : { found: false, disallowAll: false, disallow: [], sitemaps: [], blocksProov: false };
  if (robots.blocksProov) {
    // The owner opted out of ProovBot: discover nothing.
    return { start, pages: [], brokenInternal: [], brokenExternal: [], externalChecked: 0, robots, sitemapUrls: 0, skippedByRobots: [start], capped: false, discoveredTotal: 0 };
  }

  const sitemapQueue = [...new Set([...robots.sitemaps, origin + '/sitemap.xml'])];
  const sitemapUrls = new Set<string>();
  const seenSitemaps = new Set<string>();
  while (sitemapQueue.length && seenSitemaps.size < 8 && sitemapUrls.size < maxPages * 5) {
    const sm = sitemapQueue.shift()!;
    if (seenSitemaps.has(sm)) continue;
    seenSitemaps.add(sm);
    const r = await get(sm, f, ua);
    if (r.status !== 200 || !r.body || !/<(urlset|sitemapindex)/i.test(r.body)) continue;
    const parsed = parseSitemap(r.body);
    parsed.sitemaps.forEach((s) => sitemapQueue.push(s));
    for (const u of parsed.urls) {
      const n = normalizeUrl(u);
      if (n && sameSite(n, start) && !isAsset(n)) sitemapUrls.add(n);
    }
  }

  // BFS
  type Item = { url: string; depth: number; foundBy: CrawledPage['foundBy'] };
  const queue: Item[] = [{ url: start, depth: 0, foundBy: 'start' }];
  for (const u of sitemapUrls) queue.push({ url: u, depth: 1, foundBy: 'sitemap' });
  const seen = new Set<string>([start, ...sitemapUrls]);
  const linkSources = new Map<string, Set<string>>(); // target -> pages linking to it
  const external = new Map<string, Set<string>>();
  const pages: CrawledPage[] = [];
  const skippedByRobots: string[] = [];
  let discoveredTotal = seen.size;

  while (queue.length && pages.length < maxPages) {
    const batch = queue.splice(0, Math.min(conc, maxPages - pages.length));
    await Promise.all(
      batch.map(async (item) => {
        if (isDisallowed(item.url, robots)) {
          skippedByRobots.push(item.url);
          return;
        }
        const r = await get(item.url, f, ua);
        const html = r.body && /html/i.test(r.contentType || 'text/html') ? r.body : null;
        const links: string[] = [];
        let title: string | null = null;
        if (html) {
          const root = parse(html);
          title = root.querySelector('title')?.text.trim() || null;
          for (const a of root.querySelectorAll('a[href]')) {
            const n = normalizeUrl(a.getAttribute('href') ?? '', r.finalUrl || item.url);
            if (!n || isAsset(n)) continue;
            if (sameSite(n, start)) {
              links.push(n);
              if (!linkSources.has(n)) linkSources.set(n, new Set());
              linkSources.get(n)!.add(item.url);
              if (!seen.has(n)) {
                seen.add(n);
                discoveredTotal++;
                if (item.depth + 1 <= maxDepth) queue.push({ url: n, depth: item.depth + 1, foundBy: 'link' });
              }
            } else {
              if (!external.has(n)) external.set(n, new Set());
              external.get(n)!.add(item.url);
            }
          }
        }
        const page: CrawledPage = {
          url: item.url,
          finalUrl: r.finalUrl,
          status: r.status,
          contentType: r.contentType,
          html,
          headers: r.headers,
          depth: item.depth,
          foundBy: item.foundBy,
          title,
          links: [...new Set(links)],
          pattern: routePattern(r.finalUrl || item.url),
          skeleton: html ? skeletonHash(html) : '',
          representative: false,
          critical: isCriticalPath(item.url),
          ...(r.error ? { error: r.error } : {}),
        };
        pages.push(page);
        opts.onProgress?.(pages.length, Math.min(maxPages, seen.size), item.url);
      }),
    );
  }

  // De-duplicate pages that redirected to the same final URL.
  const byFinal = new Map<string, CrawledPage>();
  for (const p of pages) if (!byFinal.has(p.finalUrl)) byFinal.set(p.finalUrl, p);
  const unique = [...byFinal.values()];

  // Representatives: up to N per template cluster (pattern + skeleton), plus all critical pages.
  const perCluster = opts.representativesPerTemplate ?? 2;
  const clusterCount = new Map<string, number>();
  for (const p of unique.sort((a, b) => a.depth - b.depth)) {
    if (p.status !== 200 || !p.html) continue;
    const key = p.pattern + '|' + p.skeleton;
    const n = clusterCount.get(key) ?? 0;
    if (n < perCluster || p.critical) {
      p.representative = true;
      clusterCount.set(key, n + 1);
    }
  }

  // Broken internal links (pages we fetched that failed, with where they were linked from).
  const brokenInternal: LinkIssue[] = unique
    .filter((p) => p.status === 404 || p.status === 410 || p.status >= 500)
    .map((p) => ({ url: p.url, status: p.status, foundOn: [...(linkSources.get(p.url) ?? [])].slice(0, 5) }));

  // External links: polite sample check; only 404/410 count as broken (403/429 = bot protection).
  const maxExt = opts.maxExternalChecks ?? 25;
  const extList = [...external.entries()].slice(0, maxExt);
  const brokenExternal: LinkIssue[] = [];
  await pool(extList, 4, async ([url, from]) => {
    let r = await get(url, f, ua, false);
    if (r.status === 405 || r.status === 0) r = await get(url, f, ua, false);
    if (r.status === 404 || r.status === 410) {
      brokenExternal.push({ url, status: r.status, foundOn: [...from].slice(0, 5) });
    }
  });

  return {
    start,
    pages: unique,
    brokenInternal,
    brokenExternal,
    externalChecked: extList.length,
    robots,
    sitemapUrls: sitemapUrls.size,
    skippedByRobots,
    capped: discoveredTotal > unique.length,
    discoveredTotal,
  };
}

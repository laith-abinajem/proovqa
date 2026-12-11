// Crawler — builds the page inventory for a site (no browser needed for discovery):
//   robots.txt -> sitemaps -> start page -> BFS over same-site links (depth + page caps)
// Every discovered internal URL gets a status (so broken internal links are found), external
// links are checked with a polite HEAD/GET sample, pages are clustered by template, and
// representatives + critical pages are picked for deep (browser) testing.

import { HTMLElement, parse, TextNode, type Node } from 'node-html-parser';
import { isAsset, isCriticalPath, normalizeUrl, noteSection, pageKind, routePattern, sameSite, skeletonHash } from './urls.js';
import { isDisallowed, parseRobots, parseSitemap, type Robots } from './robots.js';
import { guardedFetch, readCappedText } from '@proov/safety';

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
  /** True when the page cap stopped the crawl with pages still waiting to be opened. */
  capped: boolean;
  /** Pages found but never opened because the cap was reached (robots-disallowed ones excluded). */
  notOpened: number;
  /** Every same-site address seen, including ones that redirect to a page already counted. */
  discoveredTotal: number;
  /** Same-site links that answered with something other than a web page (feeds, files, JSON). */
  nonHtml: number;
  /** Why the start page gave nothing to test, when it didn't (for a clear error). */
  startProblem?: string;
  /** The start address answers JSON: a backend with no pages, whose API is what there is to test. */
  startIsApi?: boolean;
  /** The home address answered no page, and this path answers as an API. */
  startApi?: string;
  /** Links not opened because `skipUrl` refused them (e.g. logout links while logged in). */
  skipped: { url: string; reason: string }[];
  /** Pages left out because a link's words named them as another place (`skipLink`), each with why. `opened` when the
   *  page was opened before such a link was seen: opening it may have moved the session there. */
  namedAway: { url: string; reason: string; opened: boolean }[];
}

/** What a home address answers when it has no page there. */
const NOT_A_PAGE = new Set([400, 401, 403, 404, 405]);
/** Where a backend with nothing at its home address usually answers. */
const API_PATHS = ['/graphql', '/gql', '/health', '/healthz', '/openapi.json', '/swagger.json', '/api', '/v1', '/api/v1', '/status'];

export interface CrawlOptions {
  /** Asked before each batch: true ends the crawl with what it has. */
  shouldStop?: () => boolean;
  maxPages?: number;
  maxDepth?: number;
  concurrency?: number;
  maxExternalChecks?: number;
  representativesPerTemplate?: number;
  userAgent?: string;
  /** How pages and files are fetched; by default only public addresses are reached. */
  fetchImpl?: typeof fetch;
  /** Load pages through this instead of plain HTTP (robots.txt and sitemaps still use HTTP).
   *  Used for logged-in discovery: a browser with the session renders each page, so links
   *  that scripts add are found and the session's cookies are sent. */
  fetchPage?: (url: string) => Promise<FetchedPage>;
  /** How long to wait before asking a page that answered a server error again (default 1.5 s). */
  recheckAfterMs?: number;
  /** Return a reason to never open a URL (it is listed in `skipped`), or null to allow it. */
  skipUrl?: (url: string) => string | null;
  /** Return a reason to never open a link because of what it says (a link named after another organization), or
   *  null. A page one link refuses is opened from no link, and if it was opened before that link was seen, it and
   *  every page found through it are left out of the result; each is listed in `namedAway`. */
  skipLink?: (url: string, says: LinkWords) => string | null;
  /** Pages for which this returns true are taken first (e.g. pages a visitor cannot see). */
  prefer?: (url: string) => boolean;
  /** More pages to start from, besides the start page. */
  extraStarts?: string[];
  /** Read sitemaps for pages (default true). */
  sitemaps?: boolean;
  onProgress?: (done: number, total: number, url: string) => void;
}

export interface FetchedPage {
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
    const body = wantBody && /html|xml|text\/plain/i.test(ct || 'text/html') ? (await readCappedText(res, 3_000_000)).text : null;
    return { status: res.status, finalUrl: res.url || url, contentType: ct, body, headers };
  } catch (e) {
    return { status: 0, finalUrl: url, contentType: '', body: null, headers: {}, error: (e as Error).message };
  }
}

type Fetched = FetchedPage;

// Some APIs label their JSON answers text/html; what parses as a JSON object or list is data, not a page.
function isJsonText(body: string): boolean {
  const t = body.trim();
  if (!/^[[{]/.test(t)) return false;
  try {
    JSON.parse(t);
    return true;
  } catch {
    return false;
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

/** Everything that describes a link, as a press is described (packages/replay `describe`), each read on its own. */
export interface LinkWords {
  /** Its own label: `aria-label` and the text `aria-labelledby` points at. */
  label?: string;
  /** The words it shows and its pictures' alt text, a space between parts, so initials drawn before a name stay apart. */
  text: string;
  /** The words it shows as the page runs them together ("Ac<b>me</b>"). */
  joined: string;
  /** Its tooltip and the labels of what is inside it. */
  more: string[];
}

export function linkWords(a: HTMLElement, page?: HTMLElement): LinkWords {
  const parts: string[] = [];
  const more: string[] = [];
  const walk = (n: Node) => {
    if (n instanceof TextNode) {
      const t = n.text.trim();
      if (t) parts.push(t);
    } else if (n instanceof HTMLElement) {
      const alt = n.tagName === 'IMG' ? n.getAttribute('alt')?.trim() : undefined;
      if (alt) parts.push(alt);
      const inner = n === a ? undefined : n.getAttribute('aria-label')?.trim();
      if (inner) more.push(inner);
      n.childNodes.forEach(walk);
    }
  };
  walk(a);
  const title = a.getAttribute('title')?.trim();
  if (title) more.push(title);
  const labelled = (a.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => (id && page ? (page.getElementById(id)?.text ?? '') : ''));
  const label = [a.getAttribute('aria-label') ?? '', ...labelled].join(' ').replace(/\s+/g, ' ').trim();
  return { ...(label ? { label } : {}), text: parts.join(' ').replace(/\s+/g, ' '), joined: a.text.replace(/\s+/g, ' ').trim(), more };
}

/** The site's own pages that a page's HTML links to (no scripts, styles or pictures), each once. */
export function siteLinks(html: string, pageUrl: string, site: string): string[] {
  const out = new Set<string>();
  for (const a of parse(html).querySelectorAll('a[href]')) {
    const n = normalizeUrl(a.getAttribute('href') ?? '', pageUrl);
    if (n && !isAsset(n) && sameSite(n, site)) out.add(n);
  }
  return [...out];
}

export async function crawlSite(startUrl: string, opts: CrawlOptions = {}): Promise<CrawlResult> {
  const maxPages = opts.maxPages ?? 40;
  const maxDepth = opts.maxDepth ?? 3;
  const conc = opts.concurrency ?? 4;
  const ua = opts.userAgent ?? 'ProovBot/0.1 (+https://proovqa.com/bot)';
  const f = opts.fetchImpl ?? guardedFetch();
  const start = normalizeUrl(startUrl) ?? startUrl;
  const origin = new URL(start).origin;

  // robots + sitemaps
  const robotsRes = await get(origin + '/robots.txt', f, ua);
  const robots: Robots =
    robotsRes.status === 200 && robotsRes.body && !/<html/i.test(robotsRes.body)
      ? parseRobots(robotsRes.body)
      : { found: false, disallowAll: false, disallow: [], allow: [], ownGroup: false, sitemaps: [], blocksProov: false, blockedAgents: [] };
  if (robots.blocksProov) {
    // The owner opted out of ProovBot: discover nothing.
    return { start, pages: [], brokenInternal: [], brokenExternal: [], externalChecked: 0, robots, sitemapUrls: 0, skippedByRobots: [start], capped: false, notOpened: 0, discoveredTotal: 0, nonHtml: 0, skipped: [], namedAway: [] };
  }

  const skipped: CrawlResult['skipped'] = [];
  const allowed = (u: string) => {
    const reason = opts.skipUrl?.(u) ?? null;
    if (reason && !skipped.some((x) => x.url === u)) skipped.push({ url: u, reason });
    return !reason;
  };

  const sitemapQueue = opts.sitemaps === false ? [] : [...new Set([...robots.sitemaps, origin + '/sitemap.xml'])];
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
      if (n && sameSite(n, start) && !isAsset(n) && allowed(n)) sitemapUrls.add(n);
    }
  }

  // BFS
  type Item = { url: string; depth: number; foundBy: CrawledPage['foundBy'] };
  const queue: Item[] = [{ url: start, depth: 0, foundBy: 'start' }];
  for (const u of sitemapUrls) queue.push({ url: u, depth: 1, foundBy: 'sitemap' });
  const extra = (opts.extraStarts ?? []).map((u) => normalizeUrl(u)).filter((u): u is string => !!u && u !== start && sameSite(u, start) && !sitemapUrls.has(u) && allowed(u));
  for (const u of new Set(extra)) queue.push({ url: u, depth: 1, foundBy: 'link' });
  const seen = new Set<string>([start, ...sitemapUrls, ...extra]);
  const starts = new Set([start, ...extra]);
  // The page each page was first found on, and the pages a link's words refused, with why.
  const foundOn = new Map<string, string>();
  const refusedByLink = new Map<string, string>();
  const refusedPath = (u: string): string | undefined => {
    for (let at: string | undefined = u, hops = 0; at && hops <= maxDepth + 1; at = foundOn.get(at), hops++) {
      const why = refusedByLink.get(at);
      if (why) return at === u ? why : `was found through ${at}, which ${why}`;
    }
    return undefined;
  };
  const linkSources = new Map<string, Set<string>>(); // target -> pages linking to it
  const external = new Map<string, Set<string>>();
  const pages: CrawledPage[] = [];
  const skippedByRobots: string[] = [];
  let discoveredTotal = seen.size;
  let nonHtml = 0;
  let startProblem: string | undefined;
  let startIsApi = false;
  let startApi: string | undefined;
  // A backend often has nothing at its home address: the addresses its kind usually answers on say so.
  const apiBehind = async (home: string): Promise<string | undefined> => {
    for (const path of API_PATHS) {
      const url = new URL(path, home).toString();
      if (isDisallowed(url, robots)) continue;
      const r = await get(url, f, ua);
      if (r.status === 0) continue;
      const json = /\bjson\b/i.test(r.contentType ?? '');
      // A GraphQL address refuses a plain GET; anywhere else, a JSON "not found" is only how a site says not found.
      if (/graphql|gql/.test(path) ? r.status !== 404 && (json || r.status === 400 || r.status === 405) : json && r.status >= 200 && r.status < 300) return path;
    }
    return undefined;
  };

  // Under a page cap, cover every kind of page before a second page of the same kind:
  // a store with 300 products must not spend the whole budget on product pages.
  const kindsTaken = new Map<string, number>();
  let queueOrder = 0;
  const order = new Map<Item, number>(queue.map((it) => [it, queueOrder++]));
  const enqueue = (it: Item) => {
    order.set(it, queueOrder++);
    queue.push(it);
  };
  const sections = new Map<string, number>();
  for (const u of seen) noteSection(sections, u);
  const rank = (it: Item) => [opts.prefer && !opts.prefer(it.url) ? 1 : 0, kindsTaken.get(pageKind(it.url, sections)) ?? 0, isCriticalPath(it.url) ? 0 : 1, it.depth, order.get(it) ?? 0];
  const better = (a: number[], b: number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
    return false;
  };
  const takeBatch = (n: number): Item[] => {
    // The start page goes alone: its navigation reveals the other page kinds before we choose.
    if (pages.length === 0 && queue[0]?.foundBy === 'start') return queue.splice(0, 1);
    const out: Item[] = [];
    while (out.length < n && queue.length) {
      let best = 0;
      let bestRank = rank(queue[0]!);
      for (let i = 1; i < queue.length; i++) {
        const r = rank(queue[i]!);
        if (better(r, bestRank)) {
          best = i;
          bestRank = r;
        }
      }
      const [it] = queue.splice(best, 1);
      const kind = pageKind(it!.url, sections);
      kindsTaken.set(kind, (kindsTaken.get(kind) ?? 0) + 1);
      out.push(it!);
    }
    return out;
  };

  while (queue.length && pages.length < maxPages && !opts.shouldStop?.()) {
    const batch = takeBatch(Math.min(conc, maxPages - pages.length));
    await Promise.all(
      batch.map(async (item) => {
        if (isDisallowed(item.url, robots)) {
          skippedByRobots.push(item.url);
          return;
        }
        if (refusedPath(item.url)) return;
        const r = opts.fetchPage ? await opts.fetchPage(item.url) : await get(item.url, f, ua);
        const json = !!r.body && isJsonText(r.body);
        const html = r.body && !json && /html/i.test(r.contentType || 'text/html') ? r.body : null;
        if (item.foundBy === 'start' && r.status > 0 && (json || /\bjson\b/i.test(r.contentType ?? ''))) startIsApi = true;
        // A working link to a file, feed, text document or API answer is not a page to test.
        if (!html && r.status >= 200 && r.status < 400) {
          nonHtml++;
          if (item.foundBy === 'start') startProblem = `the start address is not a web page (${json ? 'a JSON answer' : r.contentType || 'unknown content type'})`;
          return;
        }
        if (item.foundBy === 'start' && (r.status === 0 || r.status >= 400)) {
          startProblem = r.status === 0 ? `the start page could not be reached (${r.error ?? 'network error'})` : `the start page answered HTTP ${r.status}`;
        }
        const links: string[] = [];
        let title: string | null = null;
        if (html) {
          const root = parse(html);
          title = root.querySelector('title')?.text.trim() || null;
          const here = normalizeUrl(r.finalUrl || item.url);
          for (const a of root.querySelectorAll('a[href]')) {
            const n = normalizeUrl(a.getAttribute('href') ?? '', r.finalUrl || item.url);
            if (!n || isAsset(n)) continue;
            if (sameSite(n, start)) {
              links.push(n);
              if (!linkSources.has(n)) linkSources.set(n, new Set());
              linkSources.get(n)!.add(item.url);
              // A link back to the page it is on or to a page the crawl starts from changes nothing by its address (a
              // menu item a script runs).
              const said = opts.skipLink && !refusedByLink.has(n) && !starts.has(n) && n !== item.url && n !== here ? opts.skipLink(n, linkWords(a, root)) : null;
              if (said) refusedByLink.set(n, said);
              if (!seen.has(n) && !refusedByLink.has(n) && allowed(n)) {
                seen.add(n);
                foundOn.set(n, item.url);
                noteSection(sections, n);
                discoveredTotal++;
                if (item.depth + 1 <= maxDepth) enqueue({ url: n, depth: item.depth + 1, foundBy: 'link' });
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

  // Only a home that is all there is can be a backend: with any other page it is a website with a broken
  // home, and a deeper address that is missing says nothing about the site.
  const lonely = pages.length === 1 && !queue.length && maxPages > 1 ? pages[0] : undefined;
  const homeOnly = lonely && !opts.fetchPage && lonely.foundBy === 'start' && new URL(lonely.url).pathname === '/' && NOT_A_PAGE.has(lonely.status);
  if (homeOnly && !startIsApi) {
    startApi = await apiBehind(lonely.url);
    if (startApi) startIsApi = true;
  }
  if (homeOnly && startIsApi) pages.length = 0;

  // What the cap left unopened. (Counting discovered minus kept pages would also count links that
  // redirect to a page already kept, and report a cap that was never reached.)
  const notOpened = queue.filter((it) => !isDisallowed(it.url, robots)).length;

  // A link's words refused a page after it was opened: it and what was found through it are not this crawl's.
  const opened = new Set(pages.map((p) => p.url));
  const namedAway: CrawlResult['namedAway'] = [];
  for (const u of new Set([...refusedByLink.keys(), ...opened])) {
    const why = refusedPath(u);
    if (why) namedAway.push({ url: u, reason: why, opened: opened.has(u) });
  }
  const kept = pages.filter((p) => !refusedPath(p.url));
  // De-duplicate pages that redirected to the same final URL.
  const byFinal = new Map<string, CrawledPage>();
  for (const p of kept) if (!byFinal.has(p.finalUrl)) byFinal.set(p.finalUrl, p);
  const unique = [...byFinal.values()];
  // Final page kinds, now that every discovered sibling is known.
  for (const p of unique) p.pattern = pageKind(p.finalUrl || p.url, sections);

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

  // A server error once can be a hiccup under the crawl's own load: such a page counts as broken only when the same
  // loader gets an error from it again a moment later. A 404 or 410 is the site's answer and is not asked twice.
  await pool(unique.filter((p) => p.status >= 500), 2, async (p) => {
    await new Promise((r) => setTimeout(r, opts.recheckAfterMs ?? 1500));
    const again = opts.fetchPage ? await opts.fetchPage(p.url) : await get(p.url, f, ua, false);
    if (again.status > 0 && again.status < 500) p.status = again.status;
  });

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
    capped: notOpened > 0,
    notOpened,
    discoveredTotal,
    nonHtml,
    ...(startProblem ? { startProblem } : {}),
    ...(startIsApi ? { startIsApi } : {}),
    ...(startApi ? { startApi } : {}),
    skipped,
    namedAway,
  };
}

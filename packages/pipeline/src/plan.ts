// Test plan: which pages get the full browser pass, and a crawl-only preview of the plan
// (shown before a scan starts, so the customer sees what will be tested and how long it takes).

import { crawlSite } from '@proov/crawler';
import { gatekeeperCheck } from '@proov/gatekeeper';
import { profileSite } from '@proov/profiler';
import { isPrivateOrReservedHost } from '@proov/safety';

interface Plannable {
  status: number;
  html: string | null;
  representative: boolean;
  critical: boolean;
  depth: number;
}

/** Full-pass order: home first, then critical pages, then one representative per template. */
export function pickFullPages<T extends Plannable>(pages: T[], home: T, max: number): T[] {
  return pages
    .filter((p) => p.status === 200 && p.html && (p.representative || p.critical))
    .sort((a, b) => Number(b === home) - Number(a === home) || Number(b.critical) - Number(a.critical) || a.depth - b.depth)
    .slice(0, Math.max(0, max));
}

// Rough per-page cost on one worker (measured on local scans: full ≈ 20–30 s, light ≈ 4–8 s).
const FULL_PAGE_SECONDS = 25;
const LIGHT_PAGE_SECONDS = 6;
const CRAWL_PAGE_SECONDS = 0.6;
const API_ONLY_SECONDS = 60;

export interface PlanPreview {
  ok: boolean;
  reason?: string;
  startUrl?: string;
  discoveredTotal: number;
  capped: boolean;
  skippedByRobots: number;
  templates: number;
  profile?: { primary: string; profiles: string[]; platform: string | null; locales: string[] };
  pages: { url: string; title: string | null; status: number; pattern: string; critical: boolean; pass: 'full' | 'light' | 'not-testable' }[];
  estimateSeconds: number;
  /** This address has no pages and its API answers: the scan tests that. */
  apiOnly?: boolean;
  /** Saved test logins the scan will also use, and the time they add (included in the estimate). */
  logins?: { roles: string[]; extraSeconds: number };
}

/** Rough extra time for one logged-in account: log in, find its pages, test them. Its area is
 *  usually smaller than the public site, and it is only known after logging in. */
export const loginExtraSeconds = (publicEstimateSeconds: number) => 15 + Math.round(publicEstimateSeconds * 0.6);

export async function previewPlan(
  target: string,
  opts: { maxPages: number; maxFullPages: number; trustTargets: boolean; userAgent: string; lightBrowser?: boolean; fetchImpl?: typeof fetch },
): Promise<PlanPreview> {
  const empty = { discoveredTotal: 0, capped: false, skippedByRobots: 0, templates: 0, pages: [], estimateSeconds: 0 };
  if (!/^https?:\/\//i.test(target)) return { ok: false, reason: 'Preview needs a website address (http:// or https://).', ...empty };
  const host = new URL(target).hostname;
  const allowPrivate = (host === 'localhost' || isPrivateOrReservedHost(host)) && opts.trustTargets;
  const gate = await gatekeeperCheck(target, { allowPrivate, userAgent: opts.userAgent, ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}) });
  if (gate.verdict !== 'safe') return { ok: false, reason: gate.reason ?? gate.verdict, ...empty };
  const startUrl = gate.finalUrl ?? target;
  const crawl = await crawlSite(startUrl, { maxPages: opts.maxPages, userAgent: opts.userAgent, ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}) });
  if (crawl.robots.blocksProov) return { ok: false, reason: "robots.txt opts out of ProovBot (User-agent: ProovBot / Disallow: /).", startUrl, ...empty };
  const home = crawl.pages[0];
  if (!home && crawl.startIsApi) return { ok: true, apiOnly: true, startUrl, ...empty, estimateSeconds: API_ONLY_SECONDS };
  if (!home) {
    const reason = crawl.skippedByRobots.length ? `robots.txt does not allow any of the ${crawl.skippedByRobots.length} page(s) we found.` : `No pages could be loaded${crawl.startProblem ? `: ${crawl.startProblem}` : ''}.`;
    return { ok: false, reason, startUrl, ...empty };
  }
  const profile = profileSite(home.html ?? '', crawl.pages.map((p) => p.url));
  const full = new Set(pickFullPages(crawl.pages, home, opts.maxFullPages));
  const pages = crawl.pages.map((p) => ({
    url: p.url,
    title: p.title,
    status: p.status,
    pattern: p.pattern,
    critical: p.critical,
    pass: (p.status !== 200 || !p.html ? 'not-testable' : full.has(p) ? 'full' : 'light') as 'full' | 'light' | 'not-testable',
  }));
  const fullN = pages.filter((p) => p.pass === 'full').length;
  const lightN = pages.filter((p) => p.pass === 'light').length;
  return {
    ok: true,
    startUrl,
    discoveredTotal: crawl.discoveredTotal,
    capped: crawl.capped,
    skippedByRobots: crawl.skippedByRobots.length,
    templates: new Set(pages.map((p) => p.pattern)).size,
    profile: { primary: profile.primary, profiles: profile.profiles, platform: profile.platform, locales: profile.locales },
    pages,
    estimateSeconds: Math.round(
      pages.length * CRAWL_PAGE_SECONDS + fullN * FULL_PAGE_SECONDS + lightN * (opts.lightBrowser === false ? 0.2 : LIGHT_PAGE_SECONDS) + 20,
    ),
  };
}

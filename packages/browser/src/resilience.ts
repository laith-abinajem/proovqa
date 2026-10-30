// When a third party is down: a key page loaded again with each third-party script host blocked
// in turn (a CDN, a widget, a tag manager going down is a common outage). A page that loses most
// of its visible text or controls without one host depends on it to work at all — reported for
// review (it may be the platform the site is built on). Separately, a third-party script that
// blocks rendering (in the page head with neither async nor defer) is noted: a slow host would
// leave the page blank while it waits. Nothing is clicked; only requests to that host are cut.

import { isOnSite } from '@proov/safety';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';
import type { BrowserSession, ContextOptions } from './session.js';
import { safeRoute } from './safe-route.js';

export interface ResilienceResult {
  candidates: DetectorCandidate[];
  /** Third-party script hosts tried, and whether the page held up without each. */
  hosts: { host: string; held: boolean }[];
}

const MAX_HOSTS = 6;

const pageShape = inPage(() => {
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const text = (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim().length;
  const controls = Array.from(document.querySelectorAll('a[href], button, input, select, textarea')).filter(visible).length;
  // Scripts in <head> that stop the page from rendering until they arrive.
  const blocking = Array.from(document.querySelectorAll('head script[src]'))
    .filter((s) => !s.hasAttribute('async') && !s.hasAttribute('defer') && (s.getAttribute('type') ?? 'text/javascript').match(/javascript|^$/i) && s.getAttribute('type') !== 'module')
    .map((s) => (s as HTMLScriptElement).src);
  return { text, controls, blocking };
});

async function load(session: BrowserSession, url: string, opts: ContextOptions, block?: string) {
  const ctx = await session.newContext(opts);
  try {
    if (block) await ctx.route((u) => u.hostname === block, safeRoute((r) => r.abort('connectionrefused')));
    const page = await ctx.newPage();
    const scripts: string[] = [];
    page.on('request', (r) => {
      if (r.resourceType() === 'script') scripts.push(r.url());
    });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForLoadState('load', { timeout: 20_000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    return { shape: await page.evaluate(pageShape), scripts };
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function checkResilience(session: BrowserSession, url: string, opts: ContextOptions = {}): Promise<ResilienceResult> {
  const base = await load(session, url, opts);
  const thirdParty = (u: string) => /^https?:/.test(u) && !isOnSite(u, url);
  const hosts = [...new Set(base.scripts.filter(thirdParty).map((u) => new URL(u).hostname))].slice(0, MAX_HOSTS);
  const out: ResilienceResult = { candidates: [], hosts: [] };

  const blockingHosts = [...new Set(base.shape.blocking.filter(thirdParty).map((u) => new URL(u).hostname))];
  if (blockingHosts.length) {
    out.candidates.push({
      detector: 'resilience',
      ruleId: 'perf-third-party-render-blocking',
      category: 'performance',
      severity: 'S4',
      oracle: 'standards',
      deterministic: true,
      observation: true,
      title: 'A third-party script blocks the page from showing',
      locator: 'head script[src]',
      detail: `In the page head without async or defer: scripts from ${blockingHosts.join(', ')}. While such a host is slow, visitors see a blank page; add async or defer, or load them after the page.`,
    });
  }

  for (const host of hosts) {
    const without = await load(session, url, opts, host);
    const lostText = base.shape.text > 200 && without.shape.text < base.shape.text * 0.4;
    const lostControls = base.shape.controls >= 5 && without.shape.controls < base.shape.controls * 0.4;
    const held = !lostText && !lostControls;
    out.hosts.push({ host, held });
    if (held) continue;
    out.candidates.push({
      detector: 'resilience',
      ruleId: 'functional-breaks-without-third-party',
      setup: `Block requests to ${host} (Chrome DevTools → Network → right-click a request → Block request domain), as in an outage of that service`,
      category: 'functional',
      severity: 'S3',
      oracle: 'purpose',
      deterministic: true,
      needsReview: true,
      title: `The page stops working when ${host} does not load`,
      locator: host,
      detail: `With requests to ${host} cut off (as in an outage of that service), the page showed ${without.shape.text} characters of text and ${without.shape.controls} controls, against ${base.shape.text} and ${base.shape.controls} normally. If ${host} is not the platform the site runs on, load what the page needs without it, or show a fallback.`,
    });
  }
  return out;
}

import { parse } from 'node-html-parser';
import { wordsOf } from './text.js';
import type { Detector, DetectorCandidate } from './types.js';

// Go-live hygiene at page level: staging leftovers and launch basics (rulebook § 14).

// Pages that are hidden from search on purpose (sign-in, sign-up and checkout steps, account,
// thank-you, search results). noindex there is good practice, not a leftover.
const UTILITY_SEGMENT =
  /^(log-?in|sign-?in|sign-?up|sign-?out|log-?out|register|signup|start|get-started|onboarding|checkout|cart|basket|bag|account|my-account|profile|orders?|thank-?you|thanks|success|confirm(ation)?|verify|reset|forgot(-password)?|password|search|admin|dashboard|preview|unsubscribe|cdn-cgi|wp-admin|wp-login\.php)$/i;

export function isUtilityPage(url: string): boolean {
  try {
    return new URL(url).pathname.split('/').some((seg) => UTILITY_SEGMENT.test(seg));
  } catch {
    return false;
  }
}

function isHomePage(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'file:' || u.pathname === '/' || u.pathname === '' || /^\/(index\.html?|[a-z]{2}(-[a-z]{2})?\/?)$/i.test(u.pathname);
  } catch {
    return false;
  }
}

export const hygieneDetector: Detector = (html, ctx) => {
  const root = parse(html);
  const out: DetectorCandidate[] = [];
  const add = (c: Omit<DetectorCandidate, 'detector' | 'deterministic'>) => out.push({ detector: 'hygiene', deterministic: true, ...c });

  const robotsMeta = (root.querySelector('meta[name="robots"]')?.getAttribute('content') ?? '').toLowerCase();
  const xRobots = (ctx.headers?.['x-robots-tag'] ?? '').toLowerCase();
  if ((/noindex/.test(robotsMeta) || /noindex/.test(xRobots)) && !isUtilityPage(ctx.url)) {
    const locator = robotsMeta ? 'meta[name="robots"]' : 'response header: x-robots-tag';
    if (isHomePage(ctx.url)) {
      // A hidden home page is the classic staging leftover: the whole site drops out of search.
      add({
        ruleId: 'golive-noindex',
        category: 'seo',
        severity: ctx.url.startsWith('file://') ? 'S4' : 'S2',
        oracle: 'claims',
        title: 'Home page tells search engines not to index it (noindex) — often a staging leftover',
        locator,
      });
    } else {
      add({
        ruleId: 'seo-noindex-page',
        category: 'seo',
        severity: 'S3',
        oracle: 'claims',
        title: 'Page is hidden from search engines (noindex) — confirm this is intended',
        locator,
      });
    }
  }

  if (!root.querySelector('meta[name="viewport"]')) {
    add({
      ruleId: 'responsive-no-viewport-meta',
      category: 'responsive',
      severity: 'S3',
      oracle: 'standards',
      title: 'No <meta name="viewport"> — the page will render zoomed-out on phones',
      locator: 'head',
    });
  }

  const og = (p: string) => root.querySelector(`meta[property="og:${p}"]`)?.getAttribute('content')?.trim();
  if (!og('title') || !og('image')) {
    add({
      ruleId: 'seo-og-missing',
      category: 'seo',
      severity: 'S4',
      oracle: 'standards',
      title: `Missing social preview tags (${[!og('title') && 'og:title', !og('image') && 'og:image'].filter(Boolean).join(', ')}) — links shared on WhatsApp/social look bare`,
      locator: 'head',
    });
  }

  const body = root.querySelector('body');
  const text = body ? wordsOf(body) : '';
  if (/\b(staging|dev environment|test environment|debug mode)\b/i.test(text.slice(0, 20000)) && !ctx.url.startsWith('file://')) {
    add({
      ruleId: 'golive-staging-text',
      category: 'content',
      severity: 'S4',
      oracle: 'image',
      title: 'Page text mentions staging/test/debug — check nothing from a test environment leaked',
      locator: 'body',
    });
  }
  return out;
};

const SPAM = /\b(viagra|cialis|casino|poker|porn|xxx|escort|payday loan|replica watches|bet365|crypto giveaway)\b/i;
const MINERS = /coinhive|cryptonight|coin-hive|webminepool|cryptoloot|minero\.cc|deepminer/i;

// Compromise indicators (S1, fast path). Never visits the suspicious links.
export const compromiseDetector: Detector = (html) => {
  const root = parse(html);
  const out: DetectorCandidate[] = [];

  for (const s of root.querySelectorAll('script')) {
    const src = s.getAttribute('src') ?? '';
    if (MINERS.test(src) || MINERS.test(s.text.slice(0, 5000))) {
      out.push({
        detector: 'compromise',
        ruleId: 'compromise-cryptominer',
        category: 'compromise',
        severity: 'S1',
        oracle: 'world',
        deterministic: true,
        title: 'Site may be hacked: a cryptocurrency-miner script is loaded',
        locator: src ? `script[src="${src}"]` : 'script',
        detail: src || 'inline script',
      });
      break;
    }
  }

  // Hidden links with spam keywords (classic SEO-spam injection).
  for (const a of root.querySelectorAll('a[href]')) {
    const style = (a.getAttribute('style') ?? '') + ' ' + (a.parentNode?.getAttribute?.('style') ?? '');
    const hidden = /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|left\s*:\s*-\d{3,}px|text-indent\s*:\s*-\d{3,}/i.test(style);
    if (hidden && (SPAM.test(a.text) || SPAM.test(a.getAttribute('href') ?? ''))) {
      out.push({
        detector: 'compromise',
        ruleId: 'compromise-hidden-spam-links',
        category: 'compromise',
        severity: 'S1',
        oracle: 'world',
        deterministic: true,
        title: 'Site may be hacked: hidden spam links injected into the page',
        locator: 'a[href]',
        detail: (a.getAttribute('href') ?? '').slice(0, 200),
      });
      break;
    }
  }
  return out;
};

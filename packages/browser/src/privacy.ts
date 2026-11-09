// Consent and trackers on the home page, as a first-time visitor who has clicked nothing: which
// known trackers load and which tracking cookies are set before any choice, whether the site
// shows a cookie banner (a consent platform or a cookie notice with an accept button), and
// whether it links its privacy policy. A banner that asks while the trackers already run is
// the site contradicting itself; trackers with no banner at all depend on the market's law,
// so they are for review. Google's consent mode (analytics sent with storage denied) counts
// as waiting. Nothing is clicked.

import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';
import type { BrowserSession, ContextOptions } from './session.js';

// The requests that send data (a script that merely loads may still be waiting for consent).
const TRACKERS: [string, RegExp][] = [
  ['Google Analytics', /^https:\/\/([\w-]+\.)?(google-analytics\.com|analytics\.google\.com)\/(g\/)?collect/],
  ['Google Ads', /^https:\/\/([\w-]+\.)?(googleadservices\.com\/pagead\/conversion|doubleclick\.net\/pagead\/)/],
  ['Meta Pixel', /^https:\/\/([\w-]+\.)?facebook\.com\/tr\b/],
  ['TikTok Pixel', /^https:\/\/analytics\.tiktok\.com\/api\//],
  ['Snap Pixel', /^https:\/\/tr\.snapchat\.com\//],
  ['LinkedIn Insight', /^https:\/\/px\.ads\.linkedin\.com\//],
  ['X (Twitter) Pixel', /^https:\/\/(analytics\.twitter\.com|t\.co\/i\/adsct)/],
  ['Microsoft Clarity', /^https:\/\/[\w-]+\.clarity\.ms\/collect/],
  ['Microsoft Ads', /^https:\/\/bat\.bing\.com\/action/],
  ['Hotjar', /^https:\/\/(in\.hotjar\.com|[\w-]+\.hotjar\.io)\//],
  ['Pinterest Tag', /^https:\/\/ct\.pinterest\.com\//],
  ['Yandex Metrica', /^https:\/\/mc\.yandex\.\w+\/watch/],
];

const TRACKING_COOKIES = /^(_ga|_ga_\w+|_gid|_gcl_au|_gcl_aw|_fbp|_fbc|_ttp|_tt_enable_cookie|_scid|_sctr|_clck|_clsk|_hjSessionUser_\d+|_hjSession_\d+|li_sugr|bcookie|lidc|_uetsid|_uetvid|_pin_unauth|MUID|_ym_uid|_ym_d|IDE|test_cookie)$/;

const CMP: [string, RegExp][] = [
  ['OneTrust', /cdn\.cookielaw\.org|onetrust/i],
  ['Cookiebot', /consent\.cookiebot\.com|cookiebot/i],
  ['CookieYes', /cdn-cookieyes\.com/i],
  ['Didomi', /privacy-center\.org|didomi/i],
  ['Usercentrics', /usercentrics\.eu/i],
  ['Complianz', /complianz/i],
  ['iubenda', /iubenda\.com/i],
  ['Osano', /osano\.com/i],
  ['Quantcast Choice', /quantcast\.mgr\.consensu\.org|cmp\.quantcast/i],
  ['TrustArc', /trustarc\.com/i],
  ['Termly', /termly\.io/i],
  ['Cookie Script', /cookie-script\.com/i],
];

export interface PrivacyResult {
  candidates: DetectorCandidate[];
  /** Trackers that loaded before any choice. */
  trackers: string[];
  /** Tracking cookies set before any choice (names only). */
  cookies: string[];
  /** The consent platform, "cookie notice", or null when the site asks nothing. */
  banner: string | null;
  privacyLink: boolean;
}

/** A cookie notice: text about cookies with a button that answers it (the phone checks read it too). */
export const COOKIE_NOTICE = {
  text: 'cookie|ملفات تعريف الارتباط|الكوكيز|ملفات الارتباط',
  accept: '^(accept|agree|allow|ok|got it|i agree|accept all|allow all|قبول|موافق|أوافق|قبول الكل|السماح)\\b',
};
export type CookieNotice = typeof COOKIE_NOTICE;

const pageFacts = inPage((words: CookieNotice) => {
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  // A cookie notice: visible text about cookies with an accept / agree button next to it.
  let notice = false;
  for (const b of Array.from(document.querySelectorAll('button, a, [role="button"], input[type="button"], input[type="submit"]'))) {
    const label = (b.textContent || (b as HTMLInputElement).value || '').trim();
    if (!new RegExp(words.accept, 'i').test(label) || !visible(b)) continue;
    const box = b.closest('div, section, aside, footer, dialog, form') ?? b.parentElement;
    if (box && new RegExp(words.text, 'i').test(box.textContent || '')) {
      notice = true;
      break;
    }
  }
  const privacyLink = Array.from(document.querySelectorAll('a[href]')).some((a) => /privacy|سياسة الخصوصية|الخصوصية/i.test(`${a.textContent} ${a.getAttribute('href')}`));
  const html = document.documentElement.outerHTML.slice(0, 400_000);
  return { notice, privacyLink, html };
});

/** Google analytics sent in consent mode with analytics storage denied ("gcs=G100" / "G110"). */
const consentModeDenied = (url: string) => /[?&]gcs=G1[01]0\b/.test(url);

export async function checkPrivacy(session: BrowserSession, url: string, opts: ContextOptions = {}): Promise<PrivacyResult> {
  const ctx = await session.newContext(opts);
  const hits = new Set<string>();
  const urls: string[] = [];
  try {
    const page = await ctx.newPage();
    page.on('request', (r) => {
      const u = r.url();
      urls.push(u);
      if (consentModeDenied(u)) return;
      for (const [name, re] of TRACKERS) if (re.test(u)) hits.add(name);
    });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForLoadState('load', { timeout: 30_000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const facts = await page.evaluate(pageFacts, COOKIE_NOTICE);
    const cookies = [...new Set((await ctx.cookies()).map((c) => c.name).filter((n) => TRACKING_COOKIES.test(n)))];
    const cmp = CMP.find(([, re]) => urls.some((u) => re.test(u)) || re.test(facts.html))?.[0] ?? null;
    const banner = cmp ?? (facts.notice ? 'cookie notice' : null);
    const trackers = [...hits];
    const candidates: DetectorCandidate[] = [];
    const tracked = trackers.length || cookies.length;
    const what = [trackers.length ? `trackers: ${trackers.join(', ')}` : '', cookies.length ? `tracking cookies: ${cookies.join(', ')}` : ''].filter(Boolean).join('; ');
    if (tracked && banner) {
      candidates.push({
        detector: 'privacy',
        ruleId: 'privacy-tracking-before-consent',
        setup: 'Open the page in a new private window (no cookies yet) and click nothing',
        category: 'privacy',
        severity: 'S3',
        oracle: 'claims',
        deterministic: true,
        title: 'Visitors are tracked before they answer the cookie banner',
        locator: 'page',
        detail: `The site asks for cookie consent (${banner}), but before any answer it already loads ${what}. Load these only after the visitor accepts (or use your consent platform's blocking / Google consent mode).`,
      });
    } else if (tracked) {
      candidates.push({
        detector: 'privacy',
        ruleId: 'privacy-tracking-without-consent',
        setup: 'Open the page in a new private window (no cookies yet) and click nothing',
        category: 'privacy',
        severity: 'S4',
        oracle: 'world',
        deterministic: true,
        needsReview: true,
        title: 'Visitors are tracked and the site asks no cookie consent',
        locator: 'page',
        detail: `On the first visit, with nothing clicked, the site loads ${what}, and shows no cookie banner. Many privacy laws (the EU's among them) require consent first — check what your market's law asks.`,
      });
    }
    if (!facts.privacyLink) {
      candidates.push({
        detector: 'privacy',
        ruleId: 'privacy-policy-link-missing',
        category: 'privacy',
        severity: tracked ? 'S3' : 'S4',
        oracle: 'world',
        deterministic: true,
        title: 'No link to a privacy policy on the home page',
        locator: 'page',
        detail: `No link to a privacy policy was found on the home page${tracked ? `, though it loads ${what}` : ''}. Visitors (and app stores, payment providers and ad platforms) expect one, usually in the footer.`,
      });
    }
    return { candidates, trackers, cookies, banner, privacyLink: facts.privacyLink };
  } finally {
    await ctx.close().catch(() => {});
  }
}

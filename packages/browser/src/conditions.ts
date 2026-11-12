// Conditions a visitor's device sets: a key page again in dark mode, with "reduce motion" on,
// as a mid-range phone on 4G (Chromium throttling), and as a visitor in Saudi Arabia (Arabic
// settings, Riyadh time). What shows only under a condition is a finding of its own: text with
// low contrast only in dark mode, animations that ignore "reduce motion", main content that
// takes over 4 s to appear on 4G, a page that breaks only with Saudi settings. Nothing is clicked.

import type { Page } from 'playwright';
import { contrastFailures } from './axe.js';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';
import { measurePerformance } from './perf.js';
import { bounded, TookTooLong } from './bounded.js';
import { attachElementShots } from './screenshots.js';
import { sourceOf, watchErrors } from './script-errors.js';
import type { BrowserSession, ContextOptions } from './session.js';

export interface ConditionsResult {
  candidates: DetectorCandidate[];
  /** The page looks different in dark mode (it has one). */
  darkMode: boolean;
  /** Largest contentful paint on the throttled phone, in ms (Chromium only). */
  slowLcp: number | null;
  /** The page as a visitor with Saudi settings sees it: its language (`<html lang>`) and
   *  whether it is the same language as with English settings. Null when it could not load. */
  saudi: { lang: string; sameAsEnglish: boolean } | null;
  checkErrors: string[];
  /** A step ran past its time limit: the browser may be stuck — restart it before reusing it. */
  stalled?: boolean;
}

/** Longest one condition (dark mode, reduce motion, the Saudi visitor, 4G) may take on a page. */
export const STEP_LIMIT_MS = 180_000;

/** Mid-range phone on 4G: Lighthouse-like mobile throttling. */
export const SLOW_4G = { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8, cpuSlowdown: 4 };
const SLOW_LCP_MS = 4000;

/** A visitor in Saudi Arabia: Arabic (Saudi Arabia) settings and Riyadh time. With "ar-SA" the
 *  browser's own formatting writes dates in the Hijri calendar with Arabic-Indic digits, and
 *  numbers with Arabic-Indic digits — which parseFloat() reads as NaN (verified in ICU 72). */
export const SAUDI_VISITOR = { locale: 'ar-SA', timezoneId: 'Asia/Riyadh' } as const;

/** The first step a person takes to see what a visitor setting shows (a finding's setup). */
const SETUP = {
  dark: 'Set the device to dark mode (prefers-color-scheme: dark)',
  motion: 'Turn on "reduce motion" in the device settings (prefers-reduced-motion: reduce)',
  saudi: 'Set the browser language to Arabic (Saudi Arabia), ar-SA, and the time zone to Asia/Riyadh',
  slow4g: 'Use a mid-range phone on 4G (Chrome DevTools: 150 ms latency, 1.6 Mbps down, 4× CPU slowdown)',
};
const SAUDI_SETUP = { setup: SETUP.saudi, locale: SAUDI_VISITOR.locale, timezone: SAUDI_VISITOR.timezoneId };

/** Text a page shows when a script formatted or read a value wrongly. Arabic number formatting
 *  writes NaN as "ليس رقم" (ar-SA) or "ليس رقمًا" (ar-AE). */
const BROKEN_TEXT: [label: string, source: string][] = [
  ['Invalid Date', '\\bInvalid Date\\b'],
  ['NaN', '\\bNaN\\b'],
  ['ليس رقم', 'ليس رقم'],
  ['[object Object]', '\\[object Object\\]'],
  ['undefined', '\\bundefined\\b'],
];

const readText = inPage((patterns: [string, string][]) => {
  const name = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''}`;
  const broken: Record<string, { count: number; where: string }> = {};
  let hijri = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const el = t.parentElement;
    const text = t.textContent ?? '';
    if (!el || !text.trim() || el.closest('script,style,noscript,template,code,pre')) continue;
    if (!el.getClientRects().length || !el.checkVisibility() || getComputedStyle(el).visibility === 'hidden') continue;
    for (const [label, source] of patterns) {
      const n = text.match(new RegExp(source, 'g'))?.length ?? 0;
      if (!n) continue;
      const b = (broken[label] ??= { count: 0, where: name(el) });
      b.count += n;
    }
    // A Hijri year (1400–1499 AH is 1979–2076) followed by the Hijri marker.
    hijri += text.match(/(?:١٤[٠-٩]{2}|14\d{2})\s*هـ/g)?.length ?? 0;
  }
  return { broken, hijri, lang: document.documentElement.lang || '' };
});

interface Visit {
  /** Why the page did not open (status 400+ or a navigation error); null when it did. */
  failed: string | null;
  errors: string[];
  text: { broken: Record<string, { count: number; where: string }>; hijri: number; lang: string };
}

/** Load the page once with `opts`; the context stays open for `keep` (screenshots) when given. */
async function visit(session: BrowserSession, url: string, opts: ContextOptions, keep?: (p: Page) => Promise<void>): Promise<Visit> {
  const ctx = await session.newContext(opts);
  try {
    const p = await ctx.newPage();
    const thrown = await watchErrors(p);
    // The site's own errors only: an ad's or a widget's differ from load to load, whatever the settings.
    const siteErrors = () => thrown.all.filter((e) => sourceOf(e, url, thrown).by === 'site').map((e) => e.message.split('\n')[0]!.slice(0, 200));
    let failed: string | null = null;
    try {
      const res = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      if (res && res.status() >= 400) failed = `the page answered ${res.status()}`;
    } catch (e) {
      failed = ((e as Error).message ?? String(e)).split('\n')[0]!;
    }
    if (failed) return { failed, errors: siteErrors(), text: { broken: {}, hijri: 0, lang: '' } };
    await p.waitForLoadState('load', { timeout: 30_000 }).catch(() => {});
    await p.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    const text = await p.evaluate(readText, BROKEN_TEXT);
    if (keep) await keep(p);
    return { failed: null, errors: siteErrors(), text };
  } finally {
    await ctx.close();
  }
}

const looks = inPage(() => {
  const css = (el: Element | null) => (el ? getComputedStyle(el) : null);
  const b = css(document.body);
  const h = css(document.documentElement);
  return [b?.backgroundColor, b?.color, h?.backgroundColor, h?.color].join('|');
});

const restlessAnimations = inPage(() => {
  const name = (el: Element | null) => (el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''}` : 'page');
  const out: string[] = [];
  for (const a of document.getAnimations()) {
    if (a.playState !== 'running') continue;
    const t = a.effect?.getComputedTiming();
    const long = t && (t.iterations === Infinity || Number(t.endTime ?? 0) > 5000);
    if (!long) continue;
    const target = (a.effect as KeyframeEffect | null)?.target ?? null;
    out.push(name(target));
  }
  for (const v of Array.from(document.querySelectorAll('video'))) if (!v.paused && v.autoplay) out.push(name(v));
  return [...new Set(out)].slice(0, 10);
});

async function open(session: BrowserSession, url: string, opts: ContextOptions, page?: (p: Page) => Promise<void>) {
  const ctx = await session.newContext(opts);
  const p = await ctx.newPage();
  if (page) await page(p);
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await p.waitForLoadState('load', { timeout: 30_000 }).catch(() => {});
  await p.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  return { ctx, p };
}

export async function checkConditions(session: BrowserSession, url: string, opts: ContextOptions = {}): Promise<ConditionsResult> {
  const out: ConditionsResult = { candidates: [], darkMode: false, slowLcp: null, saudi: null, checkErrors: [] };
  // Each step has a time limit: a browser that stops answering ends this page's checks (the scan
  // then restarts it) instead of holding the scan.
  const step = async (name: string, run: () => Promise<void>) => {
    if (out.stalled) return;
    try {
      await bounded(STEP_LIMIT_MS, name, run);
    } catch (e) {
      if (e instanceof TookTooLong) out.stalled = true;
      out.checkErrors.push(`${name}: ${((e as Error).message ?? String(e)).split('\n')[0]}`);
    }
  };

  // ---- dark mode: only what fails in dark and not in light ----
  await step('dark mode', async () => {
    const light = await open(session, url, { ...opts, colorScheme: 'light' });
    let lightLook: string;
    let lightFails: Set<string>;
    try {
      lightLook = await light.p.evaluate(looks);
      lightFails = new Set(await contrastFailures(light.p));
    } finally {
      await light.ctx.close();
    }
    const dark = await open(session, url, { ...opts, colorScheme: 'dark' });
    try {
      out.darkMode = (await dark.p.evaluate(looks)) !== lightLook;
      if (!out.darkMode) return;
      const darkOnly = (await contrastFailures(dark.p)).filter((t) => !lightFails.has(t));
      if (!darkOnly.length) return;
      const c: DetectorCandidate = {
        detector: 'conditions',
        ruleId: 'a11y-color-contrast-dark',
        setup: SETUP.dark,
        category: 'accessibility',
        severity: 'S3',
        oracle: 'standards',
        deterministic: true,
        viewport: 'desktop',
        title: 'Text has too little contrast in dark mode',
        locator: darkOnly[0]!,
        detail: `${darkOnly.length} element(s) pass WCAG contrast in light mode but fail it when the visitor's device is in dark mode: ${darkOnly.slice(0, 5).join(', ')}. https://dequeuniversity.com/rules/axe/4.10/color-contrast`,
      };
      await attachElementShots(dark.p, [c], 1);
      out.candidates.push(c);
    } finally {
      await dark.ctx.close();
    }
  });

  // ---- reduce motion: animations that keep running ----
  await step('reduce motion', async () => {
    const { ctx, p } = await open(session, url, { ...opts, reducedMotion: 'reduce' });
    try {
      await p.waitForTimeout(1500);
      const moving = await p.evaluate(restlessAnimations);
      if (moving.length) {
        out.candidates.push({
          detector: 'conditions',
          ruleId: 'a11y-motion-ignores-reduce',
          setup: SETUP.motion,
          category: 'accessibility',
          severity: 'S4',
          oracle: 'standards',
          deterministic: true,
          observation: true,
          title: 'Animations keep running when the visitor asks for less motion',
          locator: moving[0]!,
          detail: `With "reduce motion" on (an accessibility setting for people with vestibular disorders), these keep moving for over 5 s or forever: ${moving.join(', ')}. Wrap them in @media (prefers-reduced-motion: no-preference) — WCAG 2.3.3, and 2.2.2 for anything that moves longer than 5 s.`,
        });
      }
    } finally {
      await ctx.close();
    }
  });

  // ---- a visitor in Saudi Arabia: only what breaks with Saudi settings and not with English ----
  await step('Saudi visitor', async () => {
    const english = await visit(session, url, opts);
    if (english.failed) return;
    const saudiOpts: ContextOptions = { ...opts, ...SAUDI_VISITOR };
    const first = await visit(session, url, saudiOpts);
    const who = 'a visitor with Arabic (Saudi Arabia) browser settings in Riyadh time';
    if (first.failed) {
      // Broken only for Saudi settings: opened again before it is reported as more than a doubt.
      const again = await visit(session, url, saudiOpts);
      out.candidates.push({
        detector: 'conditions',
        ruleId: 'i18n-page-fails-locale',
        ...SAUDI_SETUP,
        category: 'rtl-i18n',
        severity: 'S2',
        oracle: 'product',
        deterministic: true,
        reproductions: again.failed ? 2 : 1,
        ...(again.failed ? {} : { needsReview: true }),
        title: 'Page does not open for visitors with Saudi Arabic settings',
        locator: 'page',
        detail: `With English settings the page opens; for ${who} ${first.failed}${again.failed && again.failed !== first.failed ? `, then ${again.failed}` : ''}. Sites that pick a language or country from the browser's Accept-Language header ("ar-SA,ar") often redirect to a page that is missing.`,
      });
      return;
    }
    out.saudi = { lang: first.text.lang, sameAsEnglish: first.text.lang.split('-')[0]!.toLowerCase() === english.text.lang.split('-')[0]!.toLowerCase() };

    const brokenOnly = (v: Visit) => Object.entries(v.text.broken).filter(([label, b]) => b.count > (english.text.broken[label]?.count ?? 0));
    const newErrors = (v: Visit) => [...new Set(v.errors.filter((e) => !english.errors.includes(e)))];
    if (!brokenOnly(first).length && !newErrors(first).length && !(first.text.hijri > english.text.hijri)) return;

    // Something showed only with Saudi settings: a second visit with each decides what is
    // repeatable and what never shows with English settings.
    let shot: Uint8Array | undefined;
    let shotOf = '';
    const second = await visit(session, url, saudiOpts, async (p) => {
      const where = brokenOnly(first)[0]?.[1].where;
      if (!where) return;
      const c = { locator: where } as DetectorCandidate;
      await attachElementShots(p, [c], 1);
      if (c.shot) {
        shot = c.shot;
        shotOf = where;
      }
    });
    const englishAgain = await visit(session, url, opts);
    const inEnglish = (label: string) => Math.max(english.text.broken[label]?.count ?? 0, englishAgain.text.broken[label]?.count ?? 0);
    for (const [label, b] of brokenOnly(first)) {
      const repeat = second.text.broken[label]?.count ?? 0;
      if (repeat <= inEnglish(label) || b.count <= inEnglish(label)) continue;
      out.candidates.push({
        detector: 'conditions',
        ruleId: 'i18n-broken-text-locale',
        ...SAUDI_SETUP,
        category: 'rtl-i18n',
        severity: 'S2',
        oracle: 'product',
        deterministic: true,
        reproductions: 2,
        title: `Shows "${label}" to visitors with Saudi Arabic settings`,
        locator: b.where,
        detail: `"${label}" appears ${b.count} time(s) for ${who} and ${inEnglish(label)} time(s) with English settings — first in ${b.where}. A script formats or reads a date or number with the visitor's settings: with "ar-SA", numbers come out in Arabic-Indic digits (١٬٢٣٤٫٥), which parseFloat() reads as NaN, and in some browsers dates in the Hijri calendar.`,
        ...(shot && shotOf === b.where ? { shot } : {}),
      });
    }
    const errs = newErrors(first).filter((e) => second.errors.includes(e) && !englishAgain.errors.includes(e));
    if (errs.length) {
      out.candidates.push({
        detector: 'conditions',
        ruleId: 'i18n-script-error-locale',
        ...SAUDI_SETUP,
        category: 'rtl-i18n',
        severity: 'S3',
        oracle: 'product',
        deterministic: true,
        reproductions: 2,
        title: 'A script fails only for visitors with Saudi Arabic settings',
        locator: 'page',
        detail: `On two visits as ${who}, and on neither of two with English settings: ${errs.slice(0, 3).join(' · ')}.`,
      });
    }
    const hijriInEnglish = Math.max(english.text.hijri, englishAgain.text.hijri);
    if (first.text.hijri > hijriInEnglish && second.text.hijri > hijriInEnglish) {
      out.candidates.push({
        detector: 'conditions',
        ruleId: 'i18n-hijri-dates-locale',
        ...SAUDI_SETUP,
        category: 'rtl-i18n',
        severity: 'S4',
        oracle: 'users-desires',
        deterministic: true,
        observation: true,
        title: 'Dates change to the Hijri calendar for visitors with Saudi Arabic settings',
        locator: 'page',
        detail: `${first.text.hijri} date(s) show in the Hijri calendar (e.g. ١٩/٥/١٤٤٨ هـ for 30 Oct 2026) for ${who}, and not with English settings: the page formats dates in the Hijri calendar for these settings — some browsers do so by default for "ar-SA" (Chrome 130 did; Chrome 151 shows Gregorian), and a site can ask for it. If that is not what the site means to show, format with a fixed locale and calendar — toLocaleDateString('ar-SA-u-ca-gregory-nu-latn') gives 30/10/2026.`,
      });
    }
  });

  // ---- a mid-range phone on 4G (Chromium only: throttling goes through its DevTools protocol) ----
  if (session.engine === 'chromium') {
    await step('slow network', async () => {
      const measure = async () => {
        const { ctx, p } = await open(session, url, { ...opts, mobile: true, viewport: { name: 'phone', width: 390, height: 844 } }, async (page) => {
          const cdp = await page.context().newCDPSession(page);
          await cdp.send('Network.enable');
          await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: SLOW_4G.latency, downloadThroughput: SLOW_4G.downloadThroughput, uploadThroughput: SLOW_4G.uploadThroughput });
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW_4G.cpuSlowdown });
        });
        try {
          return (await measurePerformance(p)).lcp;
        } finally {
          await ctx.close();
        }
      };
      const first = await measure();
      // No largest paint recorded (the page stayed blank while measured): unknown, not fast.
      if (!first) {
        out.checkErrors.push('a phone on 4G: the page recorded no largest contentful paint, so its speed is unknown');
        return;
      }
      out.slowLcp = first;
      if (first <= SLOW_LCP_MS) return;
      // Over the line once: measured again before it is reported as more than a doubt.
      // A second measurement that fails leaves the first one, as a doubt (never a lost result).
      const second = await measure().catch((e: unknown) => {
        console.warn(`[conditions] the second 4G measurement of ${url} failed: ${(e as Error).message}`);
        return 0;
      });
      out.slowLcp = second ? Math.min(first, second) : first;
      out.candidates.push({
        detector: 'conditions',
        ruleId: 'perf-lcp-slow-4g',
        setup: SETUP.slow4g,
        category: 'performance',
        severity: 'S3',
        oracle: 'standards',
        deterministic: true,
        reproductions: second > SLOW_LCP_MS ? 2 : 1,
        ...(second > SLOW_LCP_MS ? {} : { needsReview: true }),
        viewport: 'mobile',
        title: 'Main content appears slowly on a phone on 4G',
        locator: 'page',
        detail: `Largest contentful paint ${(first / 1000).toFixed(1)} s${second ? ` and ${(second / 1000).toFixed(1)} s` : ' (a second measurement did not finish)'} (lab, mid-range phone on 4G: 150 ms latency, 1.6 Mbps down, 4× slower CPU; good ≤ 2.5 s, poor > 4 s).`,
      });
    });
  }
  return out;
}

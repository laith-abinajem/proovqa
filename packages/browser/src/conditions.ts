// Conditions a visitor's device sets: a key page again in dark mode, with "reduce motion" on,
// and as a mid-range phone on 4G (Chromium throttling). What shows only under a condition is
// a finding of its own: text with low contrast only in dark mode, animations that ignore
// "reduce motion", main content that takes over 4 s to appear on 4G. Nothing is clicked.

import type { Page } from 'playwright';
import { contrastFailures } from './axe.js';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';
import { measurePerformance } from './perf.js';
import { attachElementShots } from './screenshots.js';
import type { BrowserSession, ContextOptions } from './session.js';

export interface ConditionsResult {
  candidates: DetectorCandidate[];
  /** The page looks different in dark mode (it has one). */
  darkMode: boolean;
  /** Largest contentful paint on the throttled phone, in ms (Chromium only). */
  slowLcp: number | null;
  checkErrors: string[];
}

/** Mid-range phone on 4G: Lighthouse-like mobile throttling. */
export const SLOW_4G = { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8, cpuSlowdown: 4 };
const SLOW_LCP_MS = 4000;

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
  const out: ConditionsResult = { candidates: [], darkMode: false, slowLcp: null, checkErrors: [] };
  const step = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (e) {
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
      out.slowLcp = first;
      if (first <= SLOW_LCP_MS) return;
      // Over the line once: measured again before it is reported as more than a doubt.
      const second = await measure();
      out.slowLcp = Math.min(first, second);
      out.candidates.push({
        detector: 'conditions',
        ruleId: 'perf-lcp-slow-4g',
        category: 'performance',
        severity: 'S3',
        oracle: 'standards',
        deterministic: true,
        reproductions: second > SLOW_LCP_MS ? 2 : 1,
        ...(second > SLOW_LCP_MS ? {} : { needsReview: true }),
        viewport: 'mobile',
        title: 'Main content appears slowly on a phone on 4G',
        locator: 'page',
        detail: `Largest contentful paint ${(first / 1000).toFixed(1)} s and ${(second / 1000).toFixed(1)} s (lab, mid-range phone on 4G: 150 ms latency, 1.6 Mbps down, 4× slower CPU; good ≤ 2.5 s, poor > 4 s).`,
      });
    });
  }
  return out;
}

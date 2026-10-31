// A loading indicator that never goes away (page pass, full pages): a spinner, a "Loading…" line,
// a skeleton or a busy region still on screen well after the page loaded, and still there a while
// later — the visitor waits for content that never comes. Among the most common "page is stuck"
// reports in the public trackers Proov learned from (docs/research/public-issues). Confirmed on a
// fresh load before it counts. AI-free.

import type { Page } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';

/** How long after the page started loading an indicator may still show, and how much later the
 *  second look comes. */
export const STUCK_TIMES = { afterMs: 15_000, secondLookMs: 8_000 };

interface Loader {
  /** Tag, classes and text: the same indicator on another load has the same key. */
  key: string;
  label: string;
  /** For the element screenshot: its first class, or its text. */
  selector: string;
}

/** Visible loading indicators, and how long ago the page started loading. */
const loadersNow = inPage((): { loaders: Loader[]; sinceStart: number } => {
  const WAIT_TEXT = /^(loading|please wait|one moment|جار[ٍي]? ?التحميل|يتم التحميل|يرجى الانتظار|لحظة)\s*(\.{1,3}|…)?$/i;
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width >= 8 && r.height >= 8 && st.visibility === 'visible' && st.display !== 'none' && Number(st.opacity) > 0.1;
  };
  const keyOf = (el: Element) => `${el.tagName.toLowerCase()}.${(el.getAttribute('class') || '').split(/\s+/).filter(Boolean).sort().join('.')}|${((el as HTMLElement).innerText || '').trim().slice(0, 40)}`;
  const found = new Map<string, Loader>();
  const add = (el: Element, label: string) => {
    if (found.size >= 20 || !shown(el)) return;
    const cls = (el.getAttribute('class') || '').split(/\s+/).find((c) => /^[A-Za-z_-][\w-]*$/.test(c));
    const text = ((el as HTMLElement).innerText || '').trim().slice(0, 40);
    const selector = cls ? `${el.tagName.toLowerCase()}.${cls}` : text ? `text="${text.replace(/"/g, '')}"` : el.tagName.toLowerCase();
    found.set(keyOf(el), { key: keyOf(el), label, selector });
  };
  for (const el of Array.from(document.querySelectorAll('[aria-busy="true"], [role="progressbar"]:not([aria-valuenow]), [class*="spinner" i], [class*="loader" i], [class*="loading" i], [class*="skeleton" i]'))) {
    if (el.tagName === 'IMG' || el.closest('[aria-hidden="true"]') || /loaded/i.test(el.getAttribute('class') || '')) continue;
    // An indicator inside another one is the same indicator.
    if (el.parentElement?.closest('[aria-busy="true"], [class*="spinner" i], [class*="loader" i], [class*="loading" i], [class*="skeleton" i]')) continue;
    const text = ((el as HTMLElement).innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    add(el, text || el.getAttribute('aria-label') || `${el.tagName.toLowerCase()}.${(el.getAttribute('class') || '').split(/\s+/)[0]}`);
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = (n.textContent ?? '').trim();
    if (t.length < 40 && WAIT_TEXT.test(t) && n.parentElement) add(n.parentElement, t);
  }
  return { loaders: Array.from(found.values()), sinceStart: performance.now() };
});

/** The finding for indicators still showing on a second look, or null. */
export function stuckFinding(still: Loader[], seconds: number, reproductions: number): DetectorCandidate | null {
  if (!still.length) return null;
  return {
    detector: 'stuck-loading',
    ruleId: 'ui-stuck-loading',
    category: 'functional',
    severity: 'S2',
    oracle: 'purpose',
    deterministic: false,
    reproductions,
    title: 'A loading indicator never goes away',
    locator: still[0]!.selector,
    detail: `Still showing ${seconds} s after the page started loading: ${still.map((l) => `"${l.label}"`).join(', ')}.`,
  };
}

async function stillLoading(page: Page, times: typeof STUCK_TIMES): Promise<{ still: Loader[]; seconds: number }> {
  let first = await page.evaluate(loadersNow);
  if (!first.loaders.length) return { still: [], seconds: 0 };
  if (first.sinceStart < times.afterMs) {
    await page.waitForTimeout(times.afterMs - first.sinceStart);
    first = await page.evaluate(loadersNow);
    if (!first.loaders.length) return { still: [], seconds: 0 };
  }
  await page.waitForTimeout(times.secondLookMs);
  const second = await page.evaluate(loadersNow);
  const keys = new Set(first.loaders.map((l) => l.key));
  return { still: second.loaders.filter((l) => keys.has(l.key)), seconds: Math.round(second.sinceStart / 1000) };
}

/** Loading indicators still on screen 15 s after the page started loading and 8 s later (`times`); seen
 *  again on a fresh load before it is a bug. Costs time only on a page that shows one. */
export async function checkStuckLoading(page: Page, url: string, times = STUCK_TIMES): Promise<DetectorCandidate[]> {
  const first = await stillLoading(page, times);
  if (!first.still.length) return [];
  let reproductions = 1;
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const again = await stillLoading(page, times);
    if (again.still.some((l) => first.still.some((f) => f.key === l.key))) reproductions = 2;
  } catch {
    // The second load did not finish: what was seen once stays "needs review".
  }
  return [stuckFinding(first.still, first.seconds, reproductions)!];
}

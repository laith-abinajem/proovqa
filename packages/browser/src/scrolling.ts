// A page that will not scroll, or jumps back to the top (page pass, full pages, desktop size):
// the page is taller than the window, yet the mouse wheel and the End key do not move it — a
// scroll lock a menu or popup left on, or a script that eats the wheel; or it moves and then
// snaps back to the top. "Cannot scroll" was a whole group of the public reports Proov learned
// from (docs/research/public-issues), none caught before. Skipped while a dialog is open (it locks
// scrolling on purpose). Confirmed on a fresh load before it counts. AI-free.

import type { Page } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';

const state = inPage((): { y: number; tall: boolean; dialog: boolean } => {
  const se = document.scrollingElement ?? document.documentElement;
  const dialog = Array.from(document.querySelectorAll('dialog[open], [aria-modal="true"], [role="dialog"], [role="alertdialog"]')).some((d) => {
    const r = d.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(d).visibility === 'visible';
  });
  // A page must be 200px taller than the window before it has to scroll. Locked with overflow:
  // hidden, the viewport reports the window's height; the body still holds the content's.
  const height = Math.max(se.scrollHeight, document.body?.scrollHeight ?? 0);
  return { y: scrollY, tall: height > innerHeight + 200, dialog };
});

type Seen = { kind: 'fine' | 'not-tall' | 'dialog' } | { kind: 'stuck'; height: number; window: number } | { kind: 'jumps-back'; reached: number };

/** Starts recording the furthest the page scrolls; `furthest` reads it. */
const watchScroll = inPage(() => {
  const w = window as unknown as { __proovMaxY: number; __proovOnScroll?: () => void };
  w.__proovMaxY = 0;
  if (w.__proovOnScroll) removeEventListener('scroll', w.__proovOnScroll);
  w.__proovOnScroll = () => {
    w.__proovMaxY = Math.max(w.__proovMaxY, scrollY);
  };
  addEventListener('scroll', w.__proovOnScroll, { passive: true });
});
const furthest = inPage(() => ({ max: (window as unknown as { __proovMaxY: number }).__proovMaxY, y: scrollY }));

async function scrollOnce(page: Page): Promise<Seen> {
  const s = await page.evaluate(state);
  if (s.dialog) return { kind: 'dialog' };
  if (!s.tall) return { kind: 'not-tall' };
  await page.evaluate(inPage(() => scrollTo(0, 0)));
  await page.evaluate(watchScroll);
  const size = page.viewportSize() ?? { width: 1280, height: 800 };
  await page.mouse.move(size.width / 2, size.height / 2);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(700);
  let seen = await page.evaluate(furthest);
  if (seen.max < 5) {
    // The wheel may have gone to a map or a slider under the mouse: the keyboard decides.
    await page.evaluate(inPage(() => (document.activeElement as HTMLElement | null)?.blur()));
    await page.keyboard.press('End');
    await page.waitForTimeout(700);
    seen = await page.evaluate(furthest);
  }
  if (seen.max < 5) {
    const m = await page.evaluate(inPage(() => ({ height: Math.max((document.scrollingElement ?? document.documentElement).scrollHeight, document.body?.scrollHeight ?? 0), window: innerHeight })));
    return { kind: 'stuck', ...m };
  }
  // It moved: it must stay where it went.
  await page.waitForTimeout(1500);
  const after = await page.evaluate(furthest);
  return after.y < 5 ? { kind: 'jumps-back', reached: Math.round(after.max) } : { kind: 'fine' };
}

/** The finding for what one try saw, or null. */
export function scrollFinding(seen: Seen, reproductions: number): DetectorCandidate | null {
  const base = { detector: 'scrolling', category: 'functional' as const, oracle: 'purpose' as const, deterministic: false, reproductions, locator: 'html', viewport: 'desktop' };
  if (seen.kind === 'stuck')
    return {
      ...base,
      ruleId: 'ui-page-wont-scroll',
      severity: 'S2',
      title: 'The page does not scroll',
      detail: `The page is ${seen.height}px tall in a ${seen.window}px window, but neither the mouse wheel nor the End key moved it.`,
    };
  if (seen.kind === 'jumps-back')
    return {
      ...base,
      ruleId: 'ui-scroll-jumps-back',
      severity: 'S3',
      title: 'The page jumps back to the top after scrolling',
      detail: `Scrolled down to ${seen.reached}px; a moment later the page was back at the top.`,
    };
  return null;
}

/** Scrolls the page with the mouse wheel (and the End key); a page that does not move, or
 *  snaps back, is tried again on a fresh load. Leaves the page scrolled. */
export async function checkScrolling(page: Page, url: string): Promise<DetectorCandidate[]> {
  const first = await scrollOnce(page);
  if (!scrollFinding(first, 1)) return [];
  let reproductions = 1;
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForTimeout(1500);
    if ((await scrollOnce(page)).kind === first.kind) reproductions = 2;
  } catch {
    // The second load did not finish: what was seen once stays "needs review".
  }
  return [scrollFinding(first, reproductions)!];
}

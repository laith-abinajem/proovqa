// Phones, by touch (rulebook § Responsive: "mobile menu opens and closes; touch (tap, swipe
// carousels) works without hover; the on-screen keyboard does not hide the focused field or
// submit button"). Three checks on a 390 × 844 phone with touch, each confirmed on a fresh load:
//
// - The menu: the links a desktop visitor sees in the site's navigation must be reachable on a
//   phone — shown, or behind a menu button that opens, shows them on top, and closes again.
// - Sliders (carousels): a slider that hides some of its slides must move when swiped, or at
//   least with its arrows or dots.
// - The on-screen keyboard (keyboardHides, used by the forms test on every form it opens): with
//   the keyboard open the page is 300 px shorter — what Samsung Internet, Android in-app browsers
//   and pages with `interactive-widget=resizes-content` do — and each field, once focused, must
//   be in view and not under a fixed bar, and the submit button must be reachable by scrolling.
//
// Nothing is typed or sent: taps go to menu buttons and slider controls, every write is stopped
// (net-guard.ts), and a logged-in context already refuses logout and data-changing links.
// Chromium only (the swipe uses its touch input). AI-free.

import type { BrowserContext, Page } from 'playwright';
import { bounded, TookTooLong } from './bounded.js';
import type { DetectorCandidate } from './browser-types.js';
import type { FoundForm } from './forms.js';
import { inPage } from './in-page.js';
import { guardNetwork } from './net-guard.js';
import { COOKIE_NOTICE, type CookieNotice } from './privacy.js';
import type { BrowserSession, ContextOptions, Viewport } from './session.js';

/** The phone every touch check uses (the iPhone 15 size of the responsive check). */
export const PHONE: Viewport = { name: 'mobile', width: 390, height: 844 };
/** What an open on-screen keyboard and its suggestion bar take from that phone's height. */
export const KEYBOARD_PX = 300;

export interface PhoneResult {
  candidates: DetectorCandidate[];
  /** How the site's navigation reaches a phone visitor: shown as it is, behind a menu button
   *  that works, or "none" when a desktop visitor sees no navigation to compare with. */
  menu: 'shown' | 'opens' | 'problem' | 'none' | null;
  /** Sliders found that hide some slides, and those that moved by themselves (not judged). */
  sliders: { tested: number; autoplay: number };
  checkErrors: string[];
  /** A step ran past its time limit: the browser may be stuck — restart it before reusing it. */
  stalled?: boolean;
}

/** Longest the menu, or the sliders, may take on one page (fresh loads and a second look included). */
export const PHONE_STEP_MS = 180_000;

export interface PhoneOptions extends ContextOptions {
  envType?: 'production' | 'test';
}

const firstLine = (e: unknown) => ((e as Error)?.message ?? String(e)).split('\n')[0] || 'browser error';

async function open(ctx: BrowserContext, url: string): Promise<Page> {
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.dismiss().catch(() => {}));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(600);
  return page;
}

const phoneContext = (session: BrowserSession, opts: ContextOptions) => session.newContext({ ...opts, viewport: PHONE, mobile: true });

// ---------------------------------------------------------------------------------------------
// The menu

interface NavLink {
  href: string;
  text: string;
}

/** The links a visitor sees in the page's navigation (nav, header, side bar), once each. */
const navLinks = inPage((): NavLink[] => {
  const out: NavLink[] = [];
  const seen = new Set<string>();
  // Navigation: nav, header — and, only when they hold no menu, a side bar (an aside or .sidebar,
  // tall and narrow): an app whose menu is its side bar. Beside a site menu, a column like that is
  // more likely related links than the menu.
  const sideBar = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.height >= innerHeight * 0.6 && r.width <= innerWidth * 0.4;
  };
  const collect = (boxes: Element[]) => {
    for (const box of boxes) {
      for (const a of Array.from(box.querySelectorAll('a[href]')) as HTMLAnchorElement[]) {
        const r = a.getBoundingClientRect();
        const s = getComputedStyle(a);
        const text = (a.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
        if (r.width < 2 || r.height < 2 || s.visibility !== 'visible' || !text || /^javascript:/i.test(a.href) || seen.has(a.href)) continue;
        seen.add(a.href);
        out.push({ href: a.href, text });
      }
    }
  };
  collect(Array.from(document.querySelectorAll('nav, [role="navigation"], header')));
  if (out.length < 3) collect(Array.from(document.querySelectorAll('aside, [class*="sidebar" i], [class*="side-nav" i]')).filter(sideBar));
  return out.slice(0, 40);
});

/** For each address: 'shown' (on the screen, not hidden, not clipped, on top where it is
 *  tapped), 'covered' (there, but something else is on top of it) or 'hidden'. */
const linkStates = inPage((hrefs: string[]): ('shown' | 'covered' | 'hidden')[] => {
  const all = Array.from(document.querySelectorAll('a[href]')) as HTMLAnchorElement[];
  const clipped = (el: Element, r: DOMRect) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const b = p.getBoundingClientRect();
      if (r.right <= b.left + 1 || r.left >= b.right - 1 || r.bottom <= b.top + 1 || r.top >= b.bottom - 1) return true;
    }
    return false;
  };
  const faded = (el: Element) => {
    let o = 1;
    for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return o < 0.1;
  };
  return hrefs.map((href) => {
    let state: 'shown' | 'covered' | 'hidden' = 'hidden';
    for (const a of all.filter((x) => x.href === href)) {
      const r = a.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || !a.checkVisibility() || getComputedStyle(a).visibility !== 'visible' || faded(a)) continue;
      // Off to the side (a drawer slid out of view) is not shown.
      if (r.right <= 1 || r.left >= innerWidth - 1 || clipped(a, r)) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (cy < 0 || cy > innerHeight) {
        state = 'shown';
        continue;
      }
      const top = document.elementFromPoint(cx, cy);
      if (top && (top === a || a.contains(top) || top.contains(a))) return 'shown';
      if (state === 'hidden') state = 'covered';
    }
    return state;
  });
});

interface Toggle {
  i: number;
  label: string;
}

/** Buttons in the top of the first screen that look like they open a menu, best first. Each is
 *  marked data-proov-toggle so it can be pressed again. */
const findToggles = inPage((): Toggle[] => {
  const MENU = /menu|nav|burger|toggle|drawer|sidebar|offcanvas|القائمة|قائمة|التنقل/i;
  const OTHER = /search|بحث|cart|basket|سلة|close|إغلاق|login|log in|sign in|account|حساب|English|العربية|language|لغة/i;
  const found: { i: number; score: number; label: string }[] = [];
  let n = 0;
  for (const el of Array.from(document.querySelectorAll('button, [role="button"], a, summary, label, [aria-expanded], [aria-controls], [onclick]'))) {
    if (el.closest('[data-proov-toggle]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > 260 || !el.checkVisibility() || getComputedStyle(el).visibility !== 'visible') continue;
    const href = el.getAttribute('href');
    if (el instanceof HTMLAnchorElement && href && !href.startsWith('#') && !/^javascript:/i.test(href)) continue;
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    const name = [el.getAttribute('aria-label'), el.getAttribute('title'), el.id, typeof el.className === 'string' ? el.className : '', el.getAttribute('aria-controls'), el.getAttribute('data-target'), el.getAttribute('data-bs-target'), text.length <= 24 ? text : '']
      .filter(Boolean)
      .join(' ');
    let score = 0;
    if (MENU.test(name)) score += 3;
    if (el.hasAttribute('aria-expanded')) score += 2;
    if (el.hasAttribute('aria-controls')) score += 1;
    if (/[☰≡]/.test(text)) score += 3;
    if (!text && el.querySelector('svg, i, img, span')) score += 1;
    if (OTHER.test(name)) score -= 4;
    if (score < 2) continue;
    el.setAttribute('data-proov-toggle', String(n));
    found.push({ i: n++, score, label: (el.getAttribute('aria-label') || el.getAttribute('title') || text || `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''}`).slice(0, 40) });
  }
  return found.sort((a, b) => b.score - a.score).slice(0, 3).map(({ i, label }) => ({ i, label }));
});

/** Links on the screen right now (any address), for a menu whose phone links differ from desktop's. */
const shownLinkCount = inPage(
  () =>
    (Array.from(document.querySelectorAll('a[href]')) as HTMLAnchorElement[]).filter((a) => {
      const r = a.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.right <= 1 || r.left >= innerWidth - 1 || r.bottom <= 0 || r.top >= innerHeight) return false;
      if (!a.checkVisibility() || getComputedStyle(a).visibility !== 'visible') return false;
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!top && (top === a || a.contains(top));
    }).length,
);

/** A button inside an open menu that closes it ("×", "Close", "إغلاق"). Marked data-proov-close. */
const markCloseButton = inPage((): boolean => {
  for (const el of Array.from(document.querySelectorAll('button, [role="button"], a[href="#"], [aria-label]'))) {
    const name = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''} ${(el.textContent ?? '').trim().slice(0, 12)}`;
    if (!/close|dismiss|إغلاق|أغلق|^\s*[×✕✖xX]\s*$/i.test(name) && !/^[×✕✖]$/.test((el.textContent ?? '').trim())) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6 || r.bottom < 0 || r.top > innerHeight || !el.checkVisibility() || getComputedStyle(el).visibility !== 'visible') continue;
    el.setAttribute('data-proov-close', '');
    return true;
  }
  return false;
});

const tapSelector = async (page: Page, selector: string): Promise<string | null> => {
  try {
    await page.locator(selector).first().tap({ timeout: 2500 });
    return null;
  } catch (e) {
    return interceptedBy(e) ?? firstLine(e);
  }
};

/** What Playwright saw on top of the target ("<div class="cookie-bar">…</div>"), if anything. */
export function interceptedBy(e: unknown): string | null {
  const m = /(<[^\n]*?>)(?:…<\/\w+>)? (?:from <[^\n]*?> subtree )?intercepts pointer events/.exec((e as Error)?.message ?? '');
  return m ? m[1]!.slice(0, 120) : null;
}

type MenuSeen =
  | { kind: 'shown' | 'none' | 'opens' }
  | { kind: 'missing'; hidden: string[]; total: number }
  | { kind: 'wont-open'; hidden: string[]; total: number; tried: string[] }
  | { kind: 'covered'; toggle: string; links: string[] }
  | { kind: 'wont-close'; toggle: string }
  | { kind: 'untried'; why: string };

/** One look at the menu on a fresh phone page. */
async function menuOnce(page: Page, links: NavLink[]): Promise<MenuSeen> {
  const hrefs = links.map((l) => l.href);
  const before = await page.evaluate(linkStates, hrefs);
  // Most of the menu is on the screen as it is: nothing to open. A link under a layer (a tutorial, a dialog) is on it too.
  if (before.filter((s) => s !== 'hidden').length >= Math.ceil(links.length * 0.6)) return { kind: 'shown' };
  const hidden = links.filter((_, k) => before[k] === 'hidden').map((l) => l.text);
  const toggles = await page.evaluate(findToggles);
  if (!toggles.length) return { kind: 'missing', hidden, total: links.length };
  const url = page.url();
  const tried: string[] = [];
  let missed = '';
  let covered: MenuSeen | null = null;
  for (const [n, t] of toggles.entries()) {
    if (n > 0) {
      // A button that did not open the menu may have done something else: start again.
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForTimeout(600);
      await page.evaluate(findToggles);
    }
    const countBefore = await page.evaluate(shownLinkCount);
    const stopped = await tapSelector(page, `[data-proov-toggle="${t.i}"]`);
    if (stopped) {
      missed ||= `"${t.label}" could not be tapped: ${stopped}`;
      continue;
    }
    tried.push(t.label);
    await page.waitForTimeout(800);
    const after = await page.evaluate(linkStates, hrefs);
    const newlyShown = after.filter((s, k) => s === 'shown' && before[k] !== 'shown').length;
    const newlyCovered = after.filter((s, k) => s === 'covered' && before[k] === 'hidden');
    const moreLinks = (await page.evaluate(shownLinkCount)) - countBefore;
    const opened = newlyShown >= Math.min(2, hidden.length) || moreLinks >= 3;
    if (!opened) {
      if (newlyCovered.length >= Math.min(2, hidden.length)) covered ??= { kind: 'covered', toggle: t.label, links: links.filter((_, k) => after[k] === 'covered' && before[k] === 'hidden').map((l) => l.text) };
      continue;
    }
    // Open. It must close again: the same button, a close button in the menu, or Escape.
    const isOpen = async () => {
      const now = await page.evaluate(linkStates, hrefs);
      const still = now.filter((s, k) => s === 'shown' && before[k] !== 'shown').length;
      const extra = (await page.evaluate(shownLinkCount)) - countBefore;
      return still >= Math.min(2, hidden.length) || extra >= 3;
    };
    for (const close of ['toggle', 'close-button', 'escape'] as const) {
      if (close === 'toggle') await tapSelector(page, `[data-proov-toggle="${t.i}"]`);
      else if (close === 'close-button') {
        if (!(await page.evaluate(markCloseButton))) continue;
        await tapSelector(page, '[data-proov-close]');
      } else await page.keyboard.press('Escape');
      await page.waitForTimeout(800);
      if (!(await isOpen())) return { kind: 'opens' };
    }
    return { kind: 'wont-close', toggle: t.label };
  }
  // A tap something else stopped never reached the button, so it tells nothing of what the button does.
  return covered ?? (tried.length ? { kind: 'wont-open', hidden, total: links.length, tried } : { kind: 'untried', why: missed });
}

const list = (xs: string[], max = 5) => xs.slice(0, max).map((x) => `"${x}"`).join(', ') + (xs.length > max ? ` and ${xs.length - max} more` : '');

/** The finding for what the menu check saw, or null. */
export function menuFinding(seen: MenuSeen, reproductions: number): DetectorCandidate | null {
  const base = { detector: 'phone', category: 'responsive' as const, oracle: 'purpose' as const, deterministic: false, reproductions, viewport: 'mobile', setup: 'Use a phone (390 × 844, touch)' };
  switch (seen.kind) {
    case 'missing':
      return {
        ...base,
        ruleId: 'mobile-nav-missing',
        severity: 'S2',
        // Found by what is missing: a button Proov did not recognise may still be there.
        needsReview: true,
        locator: 'nav',
        title: 'On phones the menu links are hidden and no button shows them',
        detail: `On a 390px phone, ${seen.hidden.length} of the ${seen.total} links in the site's navigation are hidden (${list(seen.hidden)}), and Proov found no menu button at the top of the page that could show them.`,
      };
    case 'wont-open':
      return {
        ...base,
        ruleId: 'mobile-menu-wont-open',
        severity: 'S2',
        locator: 'nav',
        title: 'The menu button does nothing on phones',
        detail: `On a 390px phone, ${seen.hidden.length} of the ${seen.total} links in the site's navigation are hidden (${list(seen.hidden)}). Tapping ${list(seen.tried, 3)} did not show them.`,
      };
    case 'covered':
      return {
        ...base,
        ruleId: 'mobile-menu-covered',
        severity: 'S2',
        locator: 'nav',
        title: 'The phone menu opens behind the page',
        detail: `On a 390px phone, tapping "${seen.toggle}" opens the menu, but the page stays on top of its links (${list(seen.links)}): a tap lands on the page, not on the link.`,
      };
    case 'wont-close':
      return {
        ...base,
        ruleId: 'mobile-menu-wont-close',
        severity: 'S3',
        locator: 'nav',
        title: 'The phone menu does not close',
        detail: `On a 390px phone, "${seen.toggle}" opens the menu, but neither tapping it again, a close button in the menu, nor the Escape key closes it.`,
      };
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Sliders

const SLIDE =
  '.swiper-slide, .slick-slide:not(.slick-cloned), .splide__slide:not(.splide__slide--clone), .flickity-cell, .glide__slide:not(.glide__slide--clone), .owl-item:not(.cloned), .carousel-item, .keen-slider__slide, .embla__slide, [aria-roledescription="slide"]';
const ROOT = '.swiper, .swiper-container, .slick-slider, .splide, .flickity-enabled, .glide, .owl-carousel, .carousel, .keen-slider, .embla, [aria-roledescription="carousel"]';

interface Slider {
  i: number;
  name: string;
  slides: number;
  shown: number;
}

/** Sliders that hide some of their slides (marked data-proov-slider), at most four. A row that
 *  scrolls sideways with scroll snapping counts too. */
const findSliders = inPage(([rootSel, slideSel]: [string, string]): Slider[] => {
  const name = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''}`;
  const roots: Element[] = Array.from(document.querySelectorAll(rootSel)).filter((r) => !r.parentElement?.closest(rootSel));
  for (const el of Array.from(document.querySelectorAll('body *'))) {
    const s = getComputedStyle(el);
    if (!/x|both|inline/.test(s.scrollSnapType) || !/auto|scroll/.test(s.overflowX) || el.scrollWidth <= el.clientWidth + 20 || el.children.length < 2) continue;
    if (!roots.some((r) => r.contains(el))) roots.push(el);
  }
  const out: Slider[] = [];
  for (const root of roots) {
    const r = root.getBoundingClientRect();
    if (r.width < 150 || r.height < 60 || !root.checkVisibility() || getComputedStyle(root).visibility !== 'visible') continue;
    const slides = root.matches(rootSel) ? Array.from(root.querySelectorAll(slideSel)) : Array.from(root.children);
    if (slides.length < 2) continue;
    const shown = slides.filter((s) => {
      const b = s.getBoundingClientRect();
      if (b.width < 2 || !s.checkVisibility() || getComputedStyle(s).visibility !== 'visible') return false;
      const overlap = Math.min(b.right, r.right) - Math.max(b.left, r.left);
      return overlap >= b.width * 0.5;
    }).length;
    if (shown >= slides.length) continue;
    const i = out.length;
    root.setAttribute('data-proov-slider', String(i));
    out.push({ i, name: name(root), slides: slides.length, shown });
    if (out.length >= 4) break;
  }
  return out;
});

/** Which slides are in view, and how far the row has scrolled: changes when the slider moves. */
const sliderState = inPage(([i, slideSel]: [number, string]): string | null => {
  const root = document.querySelector(`[data-proov-slider="${i}"]`);
  if (!root) return null;
  const r = root.getBoundingClientRect();
  const slides = root.querySelectorAll(slideSel).length ? Array.from(root.querySelectorAll(slideSel)) : Array.from(root.children);
  const inView = slides
    .map((s, k) => {
      const b = s.getBoundingClientRect();
      const overlap = Math.min(b.right, r.right) - Math.max(b.left, r.left);
      return b.width < 2 || !s.checkVisibility() || getComputedStyle(s).visibility !== 'visible' ? -1 : overlap >= b.width * 0.5 ? k : -1;
    })
    .filter((k) => k >= 0);
  const scrolled = Array.from(root.querySelectorAll('*'))
    .concat(root)
    .map((e) => Math.round(e.scrollLeft))
    .find((x) => x !== 0);
  return `${inView.join(',')}|${scrolled ?? 0}`;
});

/** Marks a "next" arrow, else the second dot, of slider `i` (data-proov-slider-control). */
const markSliderControl = inPage((i: number): string | null => {
  const root = document.querySelector(`[data-proov-slider="${i}"]`);
  if (!root) return null;
  const scope = root.parentElement ?? root;
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width >= 6 && r.height >= 6 && getComputedStyle(el).visibility === 'visible';
  };
  const NEXT =
    '.swiper-button-next, .slick-next, .splide__arrow--next, .carousel-control-next, .glide__arrow--right, .owl-next, .flickity-prev-next-button.next, .embla__next, [aria-label*="next" i], [aria-label*="التالي"], [title*="next" i]';
  const DOTS = '.swiper-pagination-bullet, .slick-dots button, .carousel-indicators [data-bs-slide-to], .carousel-indicators li, .splide__pagination__page, .glide__bullet, .owl-dot';
  const next = Array.from(scope.querySelectorAll(NEXT)).find(visible);
  const dot = Array.from(scope.querySelectorAll(DOTS)).filter(visible)[1];
  const pick = next ?? dot;
  if (!pick) return null;
  pick.setAttribute('data-proov-slider-control', '');
  return next ? 'arrow' : 'dot';
});

/** What lies over slider `i` at both points a swipe starts from (a tutorial's layer, a dialog), or null when a swipe reaches it. */
const sliderCoveredBy = inPage((i: number): string | null => {
  const root = document.querySelector(`[data-proov-slider="${i}"]`);
  if (!root) return null;
  const r = root.getBoundingClientRect();
  const tops = [0.2, 0.8].map((f) => document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2));
  const outside = (t: Element | null) => !!t && !root.contains(t) && !t.contains(root);
  if (!tops.every(outside)) return null;
  const over = tops[0]!;
  return `<${over.tagName.toLowerCase()}${typeof over.className === 'string' && over.className.trim() ? ` class="${over.className.trim().slice(0, 60)}"` : ''}>`;
});

async function swipe(page: Page, i: number, rtl: boolean, reverse: boolean): Promise<void> {
  const box = await page.locator(`[data-proov-slider="${i}"]`).first().boundingBox();
  if (!box) return;
  const y = box.y + box.height / 2;
  // To the next slide the finger moves toward the start of the reading direction: right to left
  // on an English page, left to right on an Arabic one. `reverse` tries the other way.
  const fingerRight = rtl !== reverse;
  const [x0, x1] = fingerRight ? [box.x + box.width * 0.2, box.x + box.width * 0.8] : [box.x + box.width * 0.8, box.x + box.width * 0.2];
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let s = 1; s <= 8; s++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * s) / 8, y }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach().catch(() => {});
  }
}

type SliderSeen =
  | { kind: 'moves' | 'autoplay' | 'gone' }
  | { kind: 'no-swipe'; name: string; slides: number; shown: number; control: string }
  | { kind: 'stuck'; name: string; slides: number; shown: number }
  | { kind: 'untried'; why: string };

async function sliderOnce(page: Page, s: Slider): Promise<SliderSeen> {
  const at = () => page.evaluate(sliderState, [s.i, SLIDE] as [number, string]);
  await page.locator(`[data-proov-slider="${s.i}"]`).first().scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
  const start = await at();
  if (start === null) return { kind: 'gone' };
  // A slider that moves by itself cannot be judged by watching it. Looked at several times: one
  // that goes round its slides could be back where it started at any single look.
  for (let n = 0; n < 6; n++) {
    await page.waitForTimeout(450);
    if ((await at()) !== start) return { kind: 'autoplay' };
  }
  // A swipe or tap something else stops never reaches the slider, so it tells nothing of the slider.
  const over = await page.evaluate(sliderCoveredBy, s.i);
  if (over) return { kind: 'untried', why: `${over} lies over ${s.name}` };
  const rtl = await page.evaluate(inPage(() => getComputedStyle(document.documentElement).direction === 'rtl' || document.dir === 'rtl'));
  for (const reverse of [false, true]) {
    await swipe(page, s.i, rtl, reverse);
    await page.waitForTimeout(900);
    if ((await at()) !== start) return { kind: 'moves' };
  }
  const control = await page.evaluate(markSliderControl, s.i);
  if (control) {
    const stopped = await tapSelector(page, '[data-proov-slider-control]');
    if (stopped) return { kind: 'untried', why: `the ${control} of ${s.name} could not be tapped: ${stopped}` };
    await page.waitForTimeout(900);
    if ((await at()) !== start) return { kind: 'no-swipe', name: s.name, slides: s.slides, shown: s.shown, control };
  }
  return { kind: 'stuck', name: s.name, slides: s.slides, shown: s.shown };
}

export function sliderFinding(seen: SliderSeen, reproductions: number): DetectorCandidate | null {
  const base = { detector: 'phone', category: 'responsive' as const, oracle: 'purpose' as const, deterministic: false, reproductions, viewport: 'mobile', setup: 'Use a phone (390 × 844, touch)', severity: 'S3' as const };
  if (seen.kind === 'no-swipe')
    return {
      ...base,
      ruleId: 'mobile-carousel-no-swipe',
      locator: seen.name,
      title: 'A slider does not move when swiped on a phone',
      detail: `The slider (${seen.name}) shows ${seen.shown} of its ${seen.slides} slides on a 390px phone. Swiping across it, either way, did nothing; its ${seen.control === 'arrow' ? '"next" arrow moves' : 'dots move'} it.`,
    };
  if (seen.kind === 'stuck')
    return {
      ...base,
      ruleId: 'mobile-carousel-stuck',
      locator: seen.name,
      title: 'A slider cannot be moved on a phone',
      detail: `The slider (${seen.name}) shows ${seen.shown} of its ${seen.slides} slides on a 390px phone. Swiping across it, either way, did nothing, and it has no arrow or dot that moves it: the other slides cannot be reached.`,
    };
  return null;
}

// ---------------------------------------------------------------------------------------------
// The whole phone pass for one page

/** Menu and sliders on one page, as a phone visitor (a desktop load first, to know the menu). */
export async function checkPhone(session: BrowserSession, url: string, opts: PhoneOptions = {}): Promise<PhoneResult> {
  const out: PhoneResult = { candidates: [], menu: null, sliders: { tested: 0, autoplay: 0 }, checkErrors: [] };
  const guard = { envType: opts.envType ?? 'production', ...(opts.allowPrivate ? { allowPrivate: true } : {}) };
  const { envType: _env, ...ctxOpts } = opts;
  // Each step has a time limit: a browser that stops answering ends this page's phone checks
  // (the scan then restarts it) instead of holding the scan.
  const step = async (name: string, run: () => Promise<void>) => {
    if (out.stalled) return;
    try {
      await bounded(PHONE_STEP_MS, name, run);
    } catch (e) {
      if (e instanceof TookTooLong) out.stalled = true;
      out.checkErrors.push(`${name}: ${firstLine(e)}`);
    }
  };
  /** A fresh phone page with every write stopped; closed after `run`. */
  const onPhone = async <T>(run: (page: Page) => Promise<T>): Promise<T> => {
    const ctx = await phoneContext(session, ctxOpts);
    try {
      const page = await open(ctx, url);
      await guardNetwork(page, url, guard);
      return await run(page);
    } finally {
      await ctx.close().catch(() => {});
    }
  };

  await step('phone menu', async () => {
    const desk = await session.newContext(ctxOpts);
    let links: NavLink[];
    try {
      links = await (await open(desk, url)).evaluate(navLinks);
    } finally {
      await desk.close().catch(() => {});
    }
    if (links.length < 3) {
      out.menu = 'none';
      return;
    }
    const first = await onPhone((p) => menuOnce(p, links));
    if (first.kind === 'untried') {
      out.checkErrors.push(`phone menu: not tried, as ${first.why}`);
      return;
    }
    out.menu = first.kind === 'shown' ? 'shown' : first.kind === 'opens' ? 'opens' : first.kind === 'none' ? 'none' : 'problem';
    if (!menuFinding(first, 1)) return;
    const again = await onPhone((p) => menuOnce(p, links)).catch(() => null);
    out.candidates.push(menuFinding(first, again?.kind === first.kind ? 2 : 1)!);
  });

  await step('phone sliders', async () => {
    const found = await onPhone(async (page) => {
      const sliders = await page.evaluate(findSliders, [ROOT, SLIDE] as [string, string]);
      const seen: { s: Slider; seen: SliderSeen }[] = [];
      for (const s of sliders) seen.push({ s, seen: await sliderOnce(page, s) });
      return seen;
    });
    for (const { s, seen } of found) {
      if (seen.kind === 'untried') {
        out.checkErrors.push(`phone slider: not tried, as ${seen.why}`);
        continue;
      }
      if (seen.kind === 'autoplay') out.sliders.autoplay++;
      if (seen.kind === 'gone' || seen.kind === 'autoplay') continue;
      out.sliders.tested++;
      if (!sliderFinding(seen, 1)) continue;
      const again = await onPhone(async (page) => {
        const twin = (await page.evaluate(findSliders, [ROOT, SLIDE] as [string, string])).find((x) => x.i === s.i && x.name === s.name);
        return twin ? sliderOnce(page, twin) : null;
      }).catch(() => null);
      out.candidates.push(sliderFinding(seen, again?.kind === seen.kind ? 2 : 1)!);
    }
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// The on-screen keyboard (called by the forms test on a phone page with the form open)

export interface KeyboardProblem {
  /** The field's label, or the submit button's text. */
  label: string;
  what: 'field' | 'submit';
  /** Below (or above) the part of the screen the keyboard leaves, or under a fixed bar. */
  how: 'out-of-view' | 'covered';
  by?: string;
}

/** Where the element is in the window, and the fixed or sticky element on top of it, if any. */
const placeOf = inPage(([selector, cookie]: [string, CookieNotice]): { top: number; bottom: number; height: number; window: number; by: string | null } | null => {
  const el = document.querySelector(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const out = { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height), window: innerHeight, by: null as string | null };
  const cy = r.top + r.height / 2;
  if (cy < 0 || cy > innerHeight) return out;
  const top = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + Math.min(r.width / 2, 40))), cy);
  if (!top || top === el || el.contains(top) || top.contains(el) || (el.id && top.closest(`label[for="${CSS.escape(el.id)}"]`))) return out;
  for (let e: Element | null = top; e && e !== document.body; e = e.parentElement) {
    const pos = getComputedStyle(e).position;
    if (pos === 'fixed' || pos === 'sticky') {
      // A cookie notice waiting for its answer is answered before anyone types: it is not a bar over the form.
      const accept = new RegExp(cookie.accept, 'i');
      const answers = Array.from(e.querySelectorAll('button, a, [role="button"], input[type="button"]')).some((b) => accept.test((b.textContent || (b as HTMLInputElement).value || '').trim()));
      if (answers && new RegExp(cookie.text, 'i').test(e.textContent || '')) break;
      out.by = `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : typeof e.className === 'string' && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : ''}`;
      break;
    }
  }
  return out;
});

const inView = (p: { top: number; bottom: number; height: number; window: number }) => {
  const mid = p.top + p.height / 2;
  return mid >= 0 && mid <= p.window;
};

/** With the keyboard open (the window `KEYBOARD_PX` shorter): each text field of `form`, once
 *  focused, must sit in the part of the screen left over and not under a fixed bar; the submit
 *  button must be reachable by scrolling. The window is given back its height afterwards. */
export async function keyboardHides(page: Page, form: FoundForm): Promise<{ checked: number; problems: KeyboardProblem[] }> {
  const size = page.viewportSize();
  if (!size) return { checked: 0, problems: [] };
  const TEXT = ['text', 'email', 'tel', 'url', 'search', 'password', 'number', 'textarea', 'select', 'date', 'time', 'datetime-local'];
  const problems: KeyboardProblem[] = [];
  let checked = 0;
  await page.setViewportSize({ width: size.width, height: size.height - KEYBOARD_PX });
  try {
    await page.waitForTimeout(300);
    /** Scroll toward the element as a finger would (the wheel never moves a locked page). */
    const reach = async (selector: string) => {
      let p = await page.evaluate(placeOf, [selector, COOKIE_NOTICE] as [string, CookieNotice]);
      for (let n = 0; p && !inView(p) && n < 4; n++) {
        await page.mouse.move(size.width / 2, (size.height - KEYBOARD_PX) / 2);
        await page.mouse.wheel(0, p.top + p.height / 2 - p.window / 2);
        await page.waitForTimeout(250);
        p = await page.evaluate(placeOf, [selector, COOKIE_NOTICE] as [string, CookieNotice]);
      }
      return p;
    };
    for (const f of form.fields.filter((x) => TEXT.includes(x.type)).slice(0, 8)) {
      const selector = `[data-proov-field="${f.key}"]`;
      const el = page.locator(selector).first();
      if (!(await el.isVisible().catch(() => false))) continue;
      await el.focus({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(150);
      const p = await reach(selector);
      if (!p) continue;
      checked++;
      if (!inView(p)) problems.push({ label: f.label || f.name, what: 'field', how: 'out-of-view' });
      else if (p.by) problems.push({ label: f.label || f.name, what: 'field', how: 'covered', by: p.by });
    }
    const submit = `[data-proov-submit="${form.index}"]`;
    if (await page.locator(submit).first().isVisible().catch(() => false)) {
      const p = await reach(submit);
      if (p) {
        checked++;
        if (!inView(p)) problems.push({ label: form.submitLabel, what: 'submit', how: 'out-of-view' });
        else if (p.by) problems.push({ label: form.submitLabel, what: 'submit', how: 'covered', by: p.by });
      }
    }
  } finally {
    await page.setViewportSize(size).catch(() => {});
  }
  return { checked, problems };
}

/** The finding for the first field and the submit button the keyboard hides (at most two). */
export function keyboardFindings(formName: string, problems: KeyboardProblem[], reproductions: number): Omit<DetectorCandidate, 'detector' | 'locator'>[] {
  const pick = [problems.find((p) => p.what === 'field'), problems.find((p) => p.what === 'submit')].filter((p): p is KeyboardProblem => !!p);
  return pick.map((p) => ({
    ruleId: p.what === 'field' ? 'mobile-keyboard-hides-field' : 'mobile-keyboard-hides-submit',
    category: 'responsive',
    severity: 'S3',
    oracle: 'purpose',
    deterministic: false,
    reproductions,
    viewport: 'mobile',
    setup: 'Use a phone whose on-screen keyboard makes the page shorter (Samsung Internet, an app’s built-in browser, or Chrome when the page asks for it)',
    title: p.what === 'field' ? `${formName}: the phone keyboard hides "${p.label}"` : `${formName}: with the phone keyboard open, the "${p.label}" button cannot be reached`,
    detail:
      p.how === 'covered'
        ? `On a 390px phone with the on-screen keyboard open (${KEYBOARD_PX}px of the screen), ${p.what === 'field' ? `the field "${p.label}", once focused,` : `the "${p.label}" button`} is under ${p.by}, which stays fixed on the screen.`
        : `On a 390px phone with the on-screen keyboard open (${KEYBOARD_PX}px of the screen), ${p.what === 'field' ? `the field "${p.label}" stays out of view once focused, and scrolling does not bring it up` : `scrolling does not bring the "${p.label}" button into view`}.`,
  })) as Omit<DetectorCandidate, 'detector' | 'locator'>[];
}

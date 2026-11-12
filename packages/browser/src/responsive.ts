// Responsive detector — loads the page at each viewport and checks for horizontal overflow
// (the most common responsive bug): the page scrolls sideways. Purpose oracle. At the first size
// of each device group it also looks for text drawn over other text (overlap.ts).

import type { Page } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';
import { visibleControls } from './controls.js';
import { findTextOverlaps, type Overlap } from './overlap.js';
import { openPage, SCREENS, VIEWPORTS, type Screen } from './session.js';

const findOverflow = inPage((w: number) => {
  // The viewport's own scroll width (body.scrollWidth also counts content the site clips).
  const se = document.scrollingElement ?? document.documentElement;
  const scrollW = se.scrollWidth;
  if (scrollW <= w + 1) return null;
  // overflow-x: hidden/clip on <html> (or on <body>, which passes it to the viewport when <html>
  // is visible) means visitors cannot scroll sideways: wide off-canvas menus are clipped, not a bug.
  const htmlX = getComputedStyle(document.documentElement).overflowX;
  const viewportX = htmlX === 'visible' ? getComputedStyle(document.body).overflowX : htmlX;
  if (viewportX === 'hidden' || viewportX === 'clip') return null;
  // find a culprit: the first element wider than the viewport
  let culprit = 'body';
  for (const el of Array.from(document.querySelectorAll('*'))) {
    const r = (el as HTMLElement).getBoundingClientRect();
    if (r.width > w + 1 && r.left >= 0) {
      culprit = (el as HTMLElement).tagName.toLowerCase() + ((el as HTMLElement).className ? '.' + String((el as HTMLElement).className).split(' ')[0] : '');
      break;
    }
  }
  return { scrollW, culprit };
});

// How a phone or tablet lays out and zooms the page, by its viewport tag (the last one counts), as Chromium's phone
// emulation does it: 'shrunk' (no device width, or an initial scale below 1): laid out wider than the screen and shrunk
// to fit, so it is measured at desktop sizes only; 'fits': at the device width with the zoom free, so content wider than
// the screen is zoomed out to fit rather than scrolled, and only its text is measured there; 'scrolls': at the device
// width at a scale of 1 or more (initial-scale, minimum-scale or user-scalable=no), so wider content scrolls sideways.
const phoneLayout = inPage((): 'shrunk' | 'fits' | 'scrolls' => {
  const tags = document.querySelectorAll('meta[name="viewport"]');
  const tag = new Map(
    (tags[tags.length - 1]?.getAttribute('content') ?? '')
      .toLowerCase()
      .split(/[,;]/)
      .map((part): [string, string] => {
        const [k = '', v = ''] = part.split('=');
        return [k.trim(), v.trim()];
      }),
  );
  const scale = (k: string) => Number.parseFloat(tag.get(k) ?? '');
  const initial = scale('initial-scale');
  const deviceWidth = (tag.get('width') === 'device-width' || (!tag.has('width') && initial > 0)) && !(initial < 1);
  if (!deviceWidth) return 'shrunk';
  return initial >= 1 || scale('minimum-scale') >= 1 || ['no', '0'].includes(tag.get('user-scalable') ?? '') ? 'scrolls' : 'fits';
});

export interface ScreenResult {
  name: string;
  width: number;
  height: number;
  group: Screen['group'];
  label: string;
  ok: boolean;
  /** Page width when it scrolls sideways. */
  contentWidth?: number;
  culprit?: string;
  /** Labels of the visible buttons, links and fields, at the iPhone and laptop sizes only: what
   *  another engine is compared with (controls.ts). Not stored with the scan. */
  controls?: string[];
}

const GROUP_TITLE: Record<Screen['group'], string> = {
  phone: 'Page scrolls sideways on phones',
  tablet: 'Page scrolls sideways on tablets',
  desktop: 'Page scrolls sideways on desktop screens',
};
const OVERLAP_TITLE: Record<Screen['group'], string> = {
  phone: 'Text is drawn over other text on phones',
  tablet: 'Text is drawn over other text on tablets',
  desktop: 'Text is drawn over other text on desktop screens',
};
const GROUP_VIEWPORT: Record<Screen['group'], string> = { phone: 'mobile', tablet: 'tablet', desktop: 'desktop' };

// A script that lays the page out again after a resize (a slider's labels) is caught mid-move by a look made at once:
// what that look finds counts only if a look a moment later finds it too.
const SETTLE_MS = 800;
async function lookAgain<T>(page: Page, look: () => Promise<T>): Promise<T> {
  await page.waitForTimeout(SETTLE_MS);
  return look();
}

/** The page an address shows: its query may differ between two opens of the same page. */
function pageOf(url: string): string {
  if (!URL.canParse(url)) return url;
  const u = new URL(url);
  return `${u.origin}${u.pathname}${u.hash}`;
}

const titleIs = inPage((title: string) => document.title === title);
// A page's script may name it a moment after it loads (a shop's product page), so the new tab is given that long.
const TITLE_MS = 5_000;

/** Measures `wide` again in a new tab opened at the first of them and widened from there, as a visitor's phone opens the
 *  page: something a script sized to the window the page first opened in (a canvas) does not count. */
async function openedAt(page: Page, wide: ScreenResult[]): Promise<void> {
  const fresh = await page.context().newPage();
  try {
    await fresh.setViewportSize({ width: wide[0]!.width, height: wide[0]!.height });
    await openPage(fresh, page.url());
    // A session that ended, or a sign-in wall, shows another page: that is no measure of this one.
    const title = await page.title();
    const same = pageOf(fresh.url()) === pageOf(page.url()) && (await fresh.waitForFunction(titleIs, title, { timeout: TITLE_MS }).then(() => true, () => false));
    if (!same) throw new Error(`a new tab showed ${fresh.url()} ("${(await fresh.title()).slice(0, 60)}")`);
    for (const s of wide) {
      await fresh.setViewportSize({ width: s.width, height: s.height });
      await fresh.waitForTimeout(SETTLE_MS);
      const overflow = await fresh.evaluate(findOverflow, s.width);
      s.ok = !overflow;
      if (overflow) Object.assign(s, { contentWidth: overflow.scrollW, culprit: overflow.culprit });
      else {
        delete s.contentWidth;
        delete s.culprit;
      }
    }
  } finally {
    await fresh.close();
  }
}

/** Measure every screen size; one finding per device group that fails (phones / tablets /
 *  desktops), with the exact sizes in the detail — not one finding per width. */
export async function checkResponsive(page: Page, sizes: Screen[] = SCREENS, opts: { reopen?: boolean } = {}): Promise<{ candidates: DetectorCandidate[]; screens: ScreenResult[] }> {
  const screens: ScreenResult[] = [];
  const overlaps = new Map<Screen['group'], { screen: Screen; found: Overlap[] }>();
  const layout = await page.evaluate(phoneLayout);
  for (const v of sizes) {
    await page.setViewportSize({ width: v.width, height: v.height });
    const onPhone = v.group !== 'desktop';
    const overflow = onPhone && layout !== 'scrolls' ? null : await page.evaluate(findOverflow, v.width);
    const compared = VIEWPORTS.some((x) => x.name !== 'tablet' && x.width === v.width && x.height === v.height);
    const controls = compared ? await page.evaluate(visibleControls) : undefined;
    if (!(onPhone && layout === 'shrunk') && !overlaps.has(v.group)) {
      const first = await page.evaluate(findTextOverlaps, 3);
      const found = first.length ? (await lookAgain(page, () => page.evaluate(findTextOverlaps, 3))).filter((o) => first.some((f) => f.a === o.a && f.b === o.b)) : first;
      overlaps.set(v.group, { screen: v, found });
    }
    screens.push({
      name: v.name,
      width: v.width,
      height: v.height,
      group: v.group,
      label: v.label,
      ok: !overflow,
      ...(overflow ? { contentWidth: overflow.scrollW, culprit: overflow.culprit } : {}),
      ...(controls ? { controls } : {}),
    });
  }
  // back to the desktop size the other checks expect
  await page.setViewportSize({ width: VIEWPORTS[2]!.width, height: VIEWPORTS[2]!.height });
  // A page with no web address (written in place) cannot be opened again, and a logged-in one is not, so the account's
  // session is not spent on it: their resized look stands.
  const unconfirmed = new Map<Screen['group'], string>();
  for (const group of opts.reopen !== false && /^https?:/i.test(page.url()) ? (['phone', 'tablet', 'desktop'] as const) : []) {
    const wide = screens.filter((x) => x.group === group && !x.ok);
    if (wide.length) await openedAt(page, wide).catch((e: Error) => unconfirmed.set(group, (e.message.split('\n')[0] ?? '').slice(0, 120)));
  }

  const candidates: DetectorCandidate[] = [];
  for (const group of ['phone', 'tablet', 'desktop'] as const) {
    const bad = screens.filter((x) => x.group === group && !x.ok);
    if (!bad.length) continue;
    candidates.push({
      detector: 'responsive',
      ruleId: 'responsive-overflow',
      category: 'responsive',
      severity: 'S3',
      oracle: 'purpose',
      deterministic: true,
      // What only the resized window showed may be the resize's doing (a canvas sized to the first window).
      ...(unconfirmed.has(group) ? { needsReview: true } : {}),
      title: GROUP_TITLE[group],
      locator: bad[0]!.culprit ?? 'body',
      viewport: GROUP_VIEWPORT[group],
      detail: bad.map((x) => `${x.label} ${x.width}×${x.height}: page is ${x.contentWidth}px wide (widest element: ${x.culprit})`).join('\n') + (unconfirmed.has(group) ? `\nSeen after resizing the open page; a new tab at that size did not open to confirm it (${unconfirmed.get(group)}).` : ''),
    });
  }
  for (const [group, { screen, found }] of overlaps) {
    if (!found.length) continue;
    candidates.push({
      detector: 'responsive',
      ruleId: 'layout-text-overlap',
      category: 'visual',
      severity: 'S3',
      oracle: 'purpose',
      deterministic: true,
      title: OVERLAP_TITLE[group],
      locator: `"${found[0]!.a}"`,
      viewport: GROUP_VIEWPORT[group],
      detail: `${screen.label} ${screen.width}×${screen.height}: ${found.map((o) => `"${o.a}" is drawn over "${o.b}" (at ${o.x}, ${o.y})`).join('; ')}.`,
    });
  }
  return { candidates, screens };
}

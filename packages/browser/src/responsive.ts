// Responsive detector — loads the page at each viewport and checks for horizontal overflow
// (the most common responsive bug): the page scrolls sideways. Purpose oracle.

import type { Page } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';
import { SCREENS, VIEWPORTS, type Screen } from './session.js';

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
}

const GROUP_TITLE: Record<Screen['group'], string> = {
  phone: 'Page scrolls sideways on phones',
  tablet: 'Page scrolls sideways on tablets',
  desktop: 'Page scrolls sideways on desktop screens',
};
const GROUP_VIEWPORT: Record<Screen['group'], string> = { phone: 'mobile', tablet: 'tablet', desktop: 'desktop' };

/** Measure every screen size; one finding per device group that fails (phones / tablets /
 *  desktops), with the exact sizes in the detail — not one finding per width. */
export async function checkResponsive(page: Page, sizes: Screen[] = SCREENS): Promise<{ candidates: DetectorCandidate[]; screens: ScreenResult[] }> {
  const screens: ScreenResult[] = [];
  for (const v of sizes) {
    await page.setViewportSize({ width: v.width, height: v.height });
    const overflow = await page.evaluate(findOverflow, v.width);
    screens.push({
      name: v.name,
      width: v.width,
      height: v.height,
      group: v.group,
      label: v.label,
      ok: !overflow,
      ...(overflow ? { contentWidth: overflow.scrollW, culprit: overflow.culprit } : {}),
    });
  }
  // back to the desktop size the other checks expect
  await page.setViewportSize({ width: VIEWPORTS[2]!.width, height: VIEWPORTS[2]!.height });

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
      title: GROUP_TITLE[group],
      locator: bad[0]!.culprit ?? 'body',
      viewport: GROUP_VIEWPORT[group],
      detail: bad.map((x) => `${x.label} ${x.width}×${x.height}: page is ${x.contentWidth}px wide (widest element: ${x.culprit})`).join('\n'),
    });
  }
  return { candidates, screens };
}

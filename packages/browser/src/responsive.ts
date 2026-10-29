// Responsive detector — loads the page at each viewport and checks for horizontal overflow
// (the most common responsive bug): the page scrolls sideways. Purpose oracle.

import type { Page } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';
import { VIEWPORTS } from './session.js';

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

export async function checkResponsive(page: Page): Promise<DetectorCandidate[]> {
  const out: DetectorCandidate[] = [];
  for (const v of VIEWPORTS) {
    await page.setViewportSize({ width: v.width, height: v.height });
    const overflow = await page.evaluate(findOverflow, v.width);

    if (overflow) {
      out.push({
        detector: 'responsive',
        ruleId: 'responsive-overflow',
        category: 'responsive',
        severity: 'S3',
        oracle: 'purpose',
        deterministic: true,
        title: `Horizontal overflow at ${v.name} (${v.width}px): content is ${overflow.scrollW}px wide`,
        locator: overflow.culprit,
      });
    }
  }
  // reset to desktop
  await page.setViewportSize({ width: VIEWPORTS[2]!.width, height: VIEWPORTS[2]!.height });
  return out;
}

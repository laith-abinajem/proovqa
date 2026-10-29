// Screenshots — page shots per viewport (above the fold + a height-capped full page) and
// highlighted element shots for findings (the evidence the customer sees).

import type { Page } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';
import { VIEWPORTS, type Viewport } from './session.js';

export interface PageShot {
  viewport: string;
  body: Uint8Array;
}

const MAX_FULL_HEIGHT = 7000;

const pageHeight = inPage(() => Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0));
const outline = inPage((el: Element) => {
  (el as HTMLElement).dataset['proovOutline'] = (el as HTMLElement).style.outline;
  (el as HTMLElement).style.outline = '3px solid #ff3b5c';
  (el as HTMLElement).style.outlineOffset = '2px';
});
const restoreOutline = inPage((el: Element) => {
  (el as HTMLElement).style.outline = (el as HTMLElement).dataset['proovOutline'] ?? '';
});

/** Phone + tablet + desktop (above the fold) and a height-capped full page; the light pass
 *  takes phone + desktop only. */
export async function capturePageScreenshots(page: Page, opts: { fullPage?: boolean; sizes?: Viewport[] } = {}): Promise<PageShot[]> {
  const shots: PageShot[] = [];
  const sizes = opts.sizes ?? (opts.fullPage === false ? [VIEWPORTS[0]!, VIEWPORTS[2]!] : VIEWPORTS);
  for (const v of sizes) {
    await page.setViewportSize({ width: v.width, height: v.height });
    await page.waitForTimeout(250);
    shots.push({ viewport: v.name, body: await page.screenshot({ type: 'jpeg', quality: 70 }) });
  }
  if (opts.fullPage === false) return shots;
  // Full page on desktop, capped so very long pages stay small.
  const height = await page.evaluate(pageHeight);
  const clipHeight = Math.min(height, MAX_FULL_HEIGHT);
  shots.push({
    viewport: 'desktop-full',
    body: await page.screenshot({
      type: 'jpeg',
      quality: 60,
      fullPage: true,
      clip: { x: 0, y: 0, width: VIEWPORTS[2]!.width, height: Math.max(clipHeight, 1) },
    }),
  });
  return shots;
}

/** Highlight each finding's element and screenshot it with some context around it. */
export async function attachElementShots(page: Page, candidates: DetectorCandidate[], max = 8): Promise<void> {
  let taken = 0;
  for (const c of candidates) {
    if (taken >= max) break;
    if (!c.locator || c.locator === 'page' || c.locator === 'document' || c.locator.startsWith('http')) continue;
    if (c.locator.startsWith('response header')) continue;
    try {
      const loc = page.locator(c.locator).first();
      if ((await loc.count()) === 0) continue;
      await loc.scrollIntoViewIfNeeded({ timeout: 2000 });
      const box = await loc.boundingBox();
      if (!box || box.width === 0 || box.height === 0) continue;
      await loc.evaluate(outline);
      const vp = page.viewportSize() ?? { width: 1280, height: 800 };
      const pad = 60;
      const x = Math.max(0, box.x - pad);
      const y = Math.max(0, box.y - pad);
      const width = Math.min(vp.width - x, box.width + pad * 2);
      const height = Math.min(Math.max(80, box.height + pad * 2), 900);
      c.shot = await page.screenshot({ type: 'jpeg', quality: 70, clip: { x, y, width: Math.max(width, 40), height } });
      await loc.evaluate(restoreOutline);
      taken++;
    } catch {
      /* element not screenshot-able (hidden, detached, invalid selector) — keep the finding */
    }
  }
}

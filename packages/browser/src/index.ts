export * from './browser-types.js';
export * from './session.js';
export { runAxe } from './axe.js';
export { checkResponsive } from './responsive.js';
export { captureToCandidates } from './console-net.js';

import { captureToCandidates } from './console-net.js';
import { runAxe } from './axe.js';
import { checkResponsive } from './responsive.js';
import { BrowserSession, type Viewport } from './session.js';
import type { DetectorCandidate } from './browser-types.js';

/** Run all browser detectors against one URL in a fresh context. Opens and closes its own
 *  session — convenient for a one-off scan; the pipeline reuses a session across pages. */
export async function runBrowserDetectors(
  url: string,
  opts: { locale?: string; viewport?: Viewport } = {},
): Promise<DetectorCandidate[]> {
  const session = new BrowserSession();
  await session.open();
  try {
    const ctx = await session.newContext(opts);
    const { page, capture } = await session.loadWithCapture(ctx, url);
    const [axe, responsive] = [await runAxe(page), await checkResponsive(page)];
    const consoleNet = captureToCandidates(capture, url);
    await ctx.close();
    return [...axe, ...responsive, ...consoleNet];
  } finally {
    await session.close();
  }
}

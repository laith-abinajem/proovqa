export * from './browser-types.js';
export * from './session.js';
export { runAxe } from './axe.js';
export { checkNonLatinContrast } from './contrast.js';
export { checkResponsive } from './responsive.js';
export { captureToCandidates } from './console-net.js';
export { measurePerformance, perfCandidates, type PerfMetrics } from './perf.js';
export { capturePageScreenshots, attachElementShots, type PageShot } from './screenshots.js';
export { exerciseElements, type ExerciseOptions, type ExerciseResult } from './exercise.js';

import { runAxe } from './axe.js';
import type { DetectorCandidate } from './browser-types.js';
import { checkNonLatinContrast } from './contrast.js';
import { captureToCandidates } from './console-net.js';
import { exerciseElements, type ExerciseOptions } from './exercise.js';
import { measurePerformance, perfCandidates, type PerfMetrics } from './perf.js';
import { checkResponsive } from './responsive.js';
import { attachElementShots, capturePageScreenshots, type PageShot } from './screenshots.js';
import { BrowserSession, type ContextOptions } from './session.js';

export interface PageScanOptions extends ContextOptions {
  screenshots?: boolean;
  elementShots?: boolean;
  /** Element-by-element exercise (dead clicks). Only on verified / local targets. */
  exercise?: ExerciseOptions | false;
}

export interface PageScanResult {
  url: string;
  finalUrl: string;
  httpStatus: number | null;
  headers: Record<string, string>;
  html: string;
  candidates: DetectorCandidate[];
  shots: PageShot[];
  metrics: PerfMetrics | null;
  elements: { tested: number; total: number; skipped: { label: string; reason: string }[] };
  error?: string;
}

/** Full browser pass for ONE page in a fresh context: perf, axe, responsive, console/network,
 *  mixed content, element screenshots, page screenshots, then (optionally) element exercise. */
export async function scanPageInBrowser(session: BrowserSession, url: string, opts: PageScanOptions = {}): Promise<PageScanResult> {
  const ctx = await session.newContext(opts);
  try {
    const { page, capture } = await session.loadWithCapture(ctx, url);
    const metrics = await measurePerformance(page).catch(() => null);
    const axe = await runAxe(page).catch(() => [] as DetectorCandidate[]);
    const contrast = await checkNonLatinContrast(page).catch(() => [] as DetectorCandidate[]);
    const consoleNet = captureToCandidates(capture, url);
    const responsive = await checkResponsive(page).catch(() => [] as DetectorCandidate[]);
    const candidates: DetectorCandidate[] = [...axe, ...contrast, ...responsive, ...consoleNet, ...(metrics ? perfCandidates(metrics) : [])];
    if (opts.elementShots !== false) await attachElementShots(page, candidates).catch(() => {});
    const shots = opts.screenshots === false ? [] : await capturePageScreenshots(page).catch(() => [] as PageShot[]);
    const html = await page.content().catch(() => '');
    const finalUrl = page.url();
    let elements: PageScanResult['elements'] = { tested: 0, total: 0, skipped: [] };
    if (opts.exercise) {
      const ex = await exerciseElements(page, finalUrl, { ...opts.exercise, ...(opts.allowPrivate ? { allowPrivate: true } : {}) }).catch(
        () => null,
      );
      if (ex) {
        elements = { tested: ex.tested, total: ex.total, skipped: ex.skipped };
        candidates.push(...ex.candidates);
      }
    }
    return { url, finalUrl, httpStatus: capture.mainStatus, headers: capture.mainHeaders, html, candidates, shots, metrics, elements };
  } catch (e) {
    return {
      url,
      finalUrl: url,
      httpStatus: null,
      headers: {},
      html: '',
      candidates: [],
      shots: [],
      metrics: null,
      elements: { tested: 0, total: 0, skipped: [] },
      error: (e as Error).message.split('\n')[0] ?? 'browser error',
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/** One-off convenience: open a session, scan one page, close. */
export async function runBrowserDetectors(url: string, opts: PageScanOptions = {}): Promise<DetectorCandidate[]> {
  const session = new BrowserSession();
  await session.open();
  try {
    return (await scanPageInBrowser(session, url, { screenshots: false, ...opts })).candidates;
  } finally {
    await session.close();
  }
}

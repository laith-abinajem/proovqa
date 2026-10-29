// Evidence run for a page with a confirmed bug: the page loaded once more in a fresh context
// with a video and a Playwright trace (screenshots, DOM snapshots, network) — the developer
// can watch it, or open the trace at trace.playwright.dev and step through it. Same safety as
// any page load (the context's guards apply); nothing is clicked, the page is only scrolled.

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inPage } from './in-page.js';
import type { BrowserSession, ContextOptions } from './session.js';

export interface PageRecording {
  /** WebM video of the load and a slow scroll through the page. */
  video: Buffer | null;
  /** Playwright trace (zip). */
  trace: Buffer | null;
}

const pageHeight = inPage(() => document.documentElement.scrollHeight);
const scrollToTop = inPage(() => window.scrollTo(0, 0));

/** A recorded file, or null with a warning: missing evidence never stops a scan. */
const readOrWarn = (path: string, what: string) =>
  readFile(path).catch((e: unknown) => {
    console.warn(`[evidence] the ${what} could not be read: ${(e as Error).message}`);
    return null;
  });

export async function recordPage(session: BrowserSession, url: string, opts: ContextOptions = {}): Promise<PageRecording> {
  const dir = await mkdtemp(join(tmpdir(), 'proov-evidence-'));
  const ctx = await session.newContext({ ...opts, recordVideoDir: dir });
  let trace: Buffer | null = null;
  let videoPath: string | null = null;
  try {
    await ctx.tracing.start({ screenshots: true, snapshots: true });
    const page = await ctx.newPage();
    const video = page.video();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => null);
    await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
    // A slow scroll to the bottom and back, so the video shows the whole page.
    const height = await page.evaluate(pageHeight).catch(() => 0);
    const step = Math.max(300, Math.ceil(height / 6));
    for (let y = step; y < height; y += step) {
      await page.mouse.wheel(0, step).catch(() => {});
      await page.waitForTimeout(350);
    }
    await page.evaluate(scrollToTop).catch(() => {});
    await page.waitForTimeout(500);
    const tracePath = join(dir, 'trace.zip');
    await ctx.tracing.stop({ path: tracePath });
    trace = await readOrWarn(tracePath, 'trace');
    videoPath = video ? await video.path().catch(() => null) : null;
  } finally {
    // The video file is complete only once its context is closed.
    await ctx.close().catch(() => {});
  }
  const video = videoPath ? await readOrWarn(videoPath, 'video') : null;
  await rm(dir, { recursive: true, force: true }).catch(() => {});
  return { video, trace };
}

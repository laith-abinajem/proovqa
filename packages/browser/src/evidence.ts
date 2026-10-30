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

/** Evidence is extra: a page gets this long to be recorded, and its context this long to close —
 *  Playwright's own close has no limit, and with a video it waits for the file to be written, which
 *  on a stalled disk can take minutes. A page past either limit has no video or trace; the scan
 *  goes on. */
const RECORD_MS = 90_000;
const CLOSE_MS = 20_000;

/** `work` raced against `ms`: a late result is let go (and cannot become an unhandled rejection). */
async function inTime<T>(ms: number, work: Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
  const settled = work.then(
    (value) => ({ ok: true as const, value }),
    (e: unknown) => {
      console.warn(`[evidence] ${(e as Error).message.split('\n')[0]}`);
      return { ok: false as const };
    },
  );
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<{ ok: false }>((r) => (timer = setTimeout(() => r({ ok: false }), ms)));
  const out = await Promise.race([settled, late]);
  clearTimeout(timer);
  return out;
}

export async function recordPage(session: BrowserSession, url: string, opts: ContextOptions = {}): Promise<PageRecording> {
  const dir = await mkdtemp(join(tmpdir(), 'proov-evidence-'));
  const ctx = await session.newContext({ ...opts, recordVideoDir: dir });
  let trace: Buffer | null = null;
  let videoPath: string | null = null;
  const recorded = await inTime(
    RECORD_MS,
    (async () => {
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
    })(),
  );
  if (!recorded.ok) console.warn(`[evidence] ${url}: not recorded within ${RECORD_MS / 1000} s — no video or trace for it`);
  // The video file is complete only once its context is closed.
  const closed = await inTime(CLOSE_MS, ctx.close());
  if (!closed.ok) {
    console.warn(`[evidence] ${url}: the recording did not close within ${CLOSE_MS / 1000} s — its video is left out`);
    videoPath = null;
  }
  const video = recorded.ok && videoPath ? await readOrWarn(videoPath, 'video') : null;
  await rm(dir, { recursive: true, force: true }).catch(() => {});
  return { video, trace: recorded.ok ? trace : null };
}

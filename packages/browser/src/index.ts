export * from './browser-types.js';
export * from './session.js';
export { OVERLAY_SELECTORS, runAxe, runAxeWithin } from './axe.js';
export { checkNonLatinContrast } from './contrast.js';
export { checkResponsive, type ScreenResult } from './responsive.js';
export { captureToCandidates } from './console-net.js';
export { sourceOf, watchErrors, type ErrorSource, type ScriptError, type ScriptErrors } from './script-errors.js';
export { measurePerformance, perfCandidates, type PerfMetrics } from './perf.js';
export { capturePageScreenshots, attachElementShots, type PageShot } from './screenshots.js';
export { ERROR_WORDING, errorAfterClick, exerciseElements, type ExerciseOptions, type ExerciseResult } from './exercise.js';
export { checkBackButton } from './back-button.js';
export { checkListSearch, type ListSearchResult } from './list-search.js';
export { checkScrolling } from './scrolling.js';
export { checkStuckLoading } from './stuck-loading.js';
export { checkMedia } from './media.js';

import type { BrowserContext, Page } from 'playwright';
import { runAxe } from './axe.js';
import type { DetectorCandidate } from './browser-types.js';
import { checkNonLatinContrast } from './contrast.js';
import { captureToCandidates } from './console-net.js';
import { exerciseElements, type ExerciseOptions } from './exercise.js';
import { checkBackButton } from './back-button.js';
import { checkListSearch } from './list-search.js';
import { checkScrolling } from './scrolling.js';
import { checkStuckLoading } from './stuck-loading.js';
import { checkMedia } from './media.js';
import { detectLibraries, vulnerableLibraryCandidates, type LibrarySeen } from './libraries.js';
import { measurePerformance, perfCandidates, type PerfMetrics } from './perf.js';
import { checkResponsive, type ScreenResult } from './responsive.js';
import { attachElementShots, capturePageScreenshots, type PageShot } from './screenshots.js';
import type { ApiCall } from './api-capture.js';
import { BrowserSession, type ConsoleEntry, type ContextOptions, type NetworkEntry, type Screen, type Viewport } from './session.js';

export interface PageScanOptions extends ContextOptions {
  screenshots?: boolean;
  /** Given the page's picture as soon as it is taken, for the person watching the scan. */
  onShot?: (body: Uint8Array) => void;
  elementShots?: boolean;
  /** Acting on the page: searching its list, then clicking its controls (dead clicks, errors
   *  after a click). Only on verified / local targets. */
  exercise?: ExerciseOptions | false;
  /** Hard deadline for the whole page (load + every check). One slow or hostile page must
   *  never stall a scan. Default 150 s (45 s for a light pass). */
  deadlineMs?: number;
  /** Light pass for pages that share a template with a fully tested page: load, console and
   *  network errors, responsive overflow, phone + desktop screenshots. No axe, performance,
   *  contrast or clicking. */
  light?: boolean;
  /** Light pass only: the screen sizes to measure (default all 11) and to screenshot (default
   *  phone + desktop). Another engine re-checks one size: its own phone or desktop. */
  screens?: Screen[];
  shotSizes?: Viewport[];
}

export interface PageScanResult {
  /** The browser could not make a session: nothing here says anything about the page. */
  browserProblem?: true;
  /** The start of what a person sees on the page, read in the browser. */
  shows?: string;
  /** All the text a person can see on the page (none the page's styles hide), read in the browser. */
  text?: string;
  url: string;
  finalUrl: string;
  httpStatus: number | null;
  headers: Record<string, string>;
  html: string;
  candidates: DetectorCandidate[];
  shots: PageShot[];
  metrics: PerfMetrics | null;
  elements: { tested: number; total: number; skipped: { label: string; reason: string }[] };
  /** What some checks found to check: a list searched, videos or sound files looked at, controls clicked and watched
   *  for an error (none means not tested). */
  checked: { listSearched: boolean; media: number; actions: number };
  /** Checks that failed on this page — the page result is partial, and the report says so. */
  checkErrors: string[];
  /** Responsive result per screen size (empty when the check could not run). */
  screens: ScreenResult[];
  /** Console messages and network requests seen while the page loaded and was checked. */
  evidence: { console: ConsoleEntry[]; network: NetworkEntry[] };
  /** The site's own API calls while the page was open. */
  api: ApiCall[];
  /** Front-end libraries the page runs, with their versions (libraries.ts). */
  libraries: LibrarySeen[];
  error?: string;
}

const firstLine = (e: unknown) => ((e as Error)?.message ?? String(e)).split('\n')[0] || 'browser error';

async function closeWithin(ctx: { close(): Promise<void> }, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const closed = await Promise.race([
    ctx.close().then(
      () => true,
      () => false,
    ),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), ms);
    }),
  ]);
  clearTimeout(timer);
  return closed;
}

/** The page's one picture for the scan: its desktop shot, or the first it has. */
function sendPicture(shots: PageShot[], onShot?: (body: Uint8Array) => void): void {
  const picture = shots.find((s) => s.viewport === 'desktop') ?? shots[0];
  if (picture) onShot?.(picture.body);
}

const SHOWS_CHARS = 600;
const TEXT_CHARS = 300_000;
// innerText leaves out what the page's styles hide, so this is the text a person can see.
const textOn = (page: Page): Promise<string> =>
  page
    .locator('body')
    .innerText({ timeout: 3000 })
    .then(
      (text) => text.replace(/\s+/g, ' ').trim().slice(0, TEXT_CHARS),
      () => '',
    );

/** Full browser pass for ONE page in a fresh context: perf, axe, responsive, console/network,
 *  mixed content, element screenshots, page screenshots, then (optionally) element exercise. */
export async function scanPageInBrowser(session: BrowserSession, url: string, opts: PageScanOptions = {}): Promise<PageScanResult> {
  const deadline = opts.deadlineMs ?? (opts.light ? 45_000 : 150_000);
  let step = 'load';
  const checkErrors: string[] = [];
  const failed = (e: unknown): PageScanResult => ({
    url,
    finalUrl: url,
    httpStatus: null,
    headers: {},
    html: '',
    candidates: [],
    shots: [],
    metrics: null,
    elements: { tested: 0, total: 0, skipped: [] },
    checked: { listSearched: false, media: 0, actions: 0 },
    checkErrors,
    screens: [],
    evidence: { console: [], network: [] },
    api: [],
    libraries: [],
    error: firstLine(e),
  });
  let ctx: BrowserContext;
  try {
    ctx = await session.newContext(opts);
  } catch (e) {
    return { ...failed(e), browserProblem: true };
  }
  const check = async <T>(name: string, run: () => Promise<T>, fallback: T): Promise<T> => {
    step = name;
    try {
      return await run();
    } catch (e) {
      checkErrors.push(`${name}: ${firstLine(e)}`);
      return fallback;
    }
  };

  const work = (async (): Promise<PageScanResult> => {
    const { page, capture } = await session.loadWithCapture(ctx, url);
    if (opts.light) {
      const resp = await check('responsive', () => checkResponsive(page, opts.screens, { reopen: !opts.storageState }), { candidates: [] as DetectorCandidate[], screens: [] as ScreenResult[] });
      const libraries = await check('libraries', () => detectLibraries(page), [] as LibrarySeen[]);
      const candidates = [...captureToCandidates(capture, url, !!opts.storageState), ...resp.candidates, ...vulnerableLibraryCandidates(libraries)];
      const shots =
        opts.screenshots === false ? [] : await check('screenshots', () => capturePageScreenshots(page, { fullPage: false, ...(opts.shotSizes ? { sizes: opts.shotSizes } : {}) }), [] as PageShot[]);
      sendPicture(shots, opts.onShot);
      const html = await check('read html', () => page.content(), '');
      const text = await textOn(page);
      const shows = text.slice(0, SHOWS_CHARS);
      const none = { tested: 0, total: 0, skipped: [] };
      return {
        url,
        finalUrl: page.url(),
        httpStatus: capture.mainStatus,
        headers: capture.mainHeaders,
        html,
        shows,
        text,
        candidates,
        shots,
        metrics: null,
        elements: none,
        checked: { listSearched: false, media: 0, actions: 0 },
        checkErrors,
        screens: resp.screens,
        evidence: { console: capture.console, network: capture.network },
        api: capture.api,
        libraries,
      };
    }
    // First, while the page is as it opened: does Back leave it? (The other checks reload it.)
    const back = await check('back button', () => checkBackButton(page, url), [] as DetectorCandidate[]);
    const metrics = await check('performance', () => measurePerformance(page), null);
    const axe = await check('accessibility', () => runAxe(page), [] as DetectorCandidate[]);
    const contrast = await check('contrast', () => checkNonLatinContrast(page), [] as DetectorCandidate[]);
    const consoleNet = captureToCandidates(capture, url, !!opts.storageState);
    const resp = await check('responsive', () => checkResponsive(page, undefined, { reopen: !opts.storageState }), { candidates: [] as DetectorCandidate[], screens: [] as ScreenResult[] });
    const libraries = await check('libraries', () => detectLibraries(page), [] as LibrarySeen[]);
    // Last of the looking checks: by now the page has had time to finish loading.
    const stuck = await check('stuck loading', () => checkStuckLoading(page, url), [] as DetectorCandidate[]);
    const candidates: DetectorCandidate[] = [...back, ...stuck, ...axe, ...contrast, ...resp.candidates, ...consoleNet, ...(metrics ? perfCandidates(metrics) : []), ...vulnerableLibraryCandidates(libraries)];
    if (opts.elementShots !== false) await check('element screenshots', () => attachElementShots(page, candidates), undefined);
    const shots = opts.screenshots === false ? [] : await check('screenshots', () => capturePageScreenshots(page), [] as PageShot[]);
    sendPicture(shots, opts.onShot);
    const html = await check('read html', () => page.content(), '');
    const text = await textOn(page);
    const shows = text.slice(0, SHOWS_CHARS);
    const finalUrl = page.url();
    // Videos and sound files: after the screenshots, as loading them changes the page.
    const media = await check('media', () => checkMedia(page, { allowPrivate: !!opts.allowPrivate }), { candidates: [] as DetectorCandidate[], checked: 0 });
    candidates.push(...media.candidates);
    const checked = { listSearched: false, media: media.checked, actions: 0 };
    // Scrolling moves the page (and may reload it): after the screenshots and the HTML.
    candidates.push(...(await check('scrolling', () => checkScrolling(page, finalUrl), [] as DetectorCandidate[])));
    let elements: PageScanResult['elements'] = { tested: 0, total: 0, skipped: [] };
    if (opts.exercise) {
      const exercise = { ...opts.exercise, ...(opts.allowPrivate ? { allowPrivate: true } : {}) };
      const search = await check('list search', () => checkListSearch(page, finalUrl, exercise), null);
      if (search) {
        candidates.push(...search.candidates);
        checked.listSearched = search.searched;
        // The search left the page filtered (or on its results): the controls are clicked on the page as it loads.
        if (search.typed) await check('reload after list search', () => page.goto(finalUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 }), null);
      }
      const ex = await check('element exercise', () => exerciseElements(page, finalUrl, exercise), null);
      if (ex) {
        elements = { tested: ex.tested, total: ex.total, skipped: ex.skipped };
        checked.actions = ex.clicked;
        candidates.push(...ex.candidates);
      }
    }
    return {
      url,
      finalUrl,
      httpStatus: capture.mainStatus,
      headers: capture.mainHeaders,
      html,
      shows,
      text,
      candidates,
      shots,
      metrics,
      elements,
      checked,
      checkErrors,
      screens: resp.screens,
      evidence: { console: capture.console, network: capture.network },
      api: capture.api,
      libraries,
    };
  })();

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`page timed out after ${Math.round(deadline / 1000)}s during ${step}`)), deadline);
  });
  try {
    // Promise.race also handles a late rejection of `work` (it rejects once the context closes).
    return await Promise.race([work, timeout]);
  } catch (e) {
    return failed(e);
  } finally {
    clearTimeout(timer);
    // A context that will not close means the browser is wedged: relaunch it for the next page.
    if (!(await closeWithin(ctx, 15_000))) await session.restart();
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
export { apiCallOf, redactUrl, answerForReview, shapeOf, stackTraceIn, type ApiCall } from './api-capture.js';
export { recordPage, type PageRecording } from './evidence.js';
export { checkConditions, SAUDI_VISITOR, SLOW_4G, type ConditionsResult } from './conditions.js';
export { checkPrivacy, type PrivacyResult } from './privacy.js';
export { advisoriesFor, compareVersions, librariesFromUrls, vulnerableLibraryCandidates, type LibrarySeen } from './libraries.js';
export { checkResilience, type ResilienceResult } from './resilience.js';
export { inPage } from './in-page.js';
export { bounded, TookTooLong } from './bounded.js';
export { checkTimeZone, STAMP, TZ_VISITORS, type TimeZoneResult } from './time-zone.js';
export { addRoute, safeRoute } from './safe-route.js';
export { browsersInScope, closeBrowsers, inBrowserScope, onBrowserActivity, refuseBrowsers } from './session.js';
export { checkPhone, keyboardFindings, keyboardHides, KEYBOARD_PX, PHONE, type KeyboardProblem, type PhoneResult } from './phone.js';
export { answerDialog, findForms, phoneTail, runFormCase, OPENS_FORM, type FoundForm, type FormField, type FormKind, type FormValues, type CaseOutcome, type HoldUntil } from './forms.js';

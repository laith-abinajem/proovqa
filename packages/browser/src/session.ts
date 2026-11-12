// Browser session — a thin wrapper over Playwright that captures what we need for evidence
// (console errors, failed requests, every request URL) and always uses a fresh, isolated
// context per page. Dialogs are dismissed, popups closed, and requests to private/reserved
// addresses are blocked inside the browser (a scanned page can't reach our network).

import { AsyncLocalStorage } from 'node:async_hooks';
import { chromium, firefox, webkit, type Browser, type BrowserContext, type Page, type Request, type Response, type Route } from 'playwright';
import { carriesSiteSecrets, type EgressProxy, isPrivateOrReservedHost, loggedInUrlRisk, SAFE_METHODS, startEgressProxy } from '@proov/safety';
import { apiCallOf, type ApiCall } from './api-capture.js';
import { inPage } from './in-page.js';
import { safeRoute } from './safe-route.js';
import { type ScriptErrors, watchErrors } from './script-errors.js';

/** Never sent while logged in: what ends the session, a page load that changes data, and a page load or a write
 *  that switches the account, but on the way in, where a chooser does. */
function blockedWhileLoggedIn(req: Request, wayIn: boolean): boolean {
  const risk = loggedInUrlRisk(req.url(), req.method());
  if (risk === 'ends-session') return true;
  if (risk === 'changes-data') return req.isNavigationRequest();
  return risk === 'switches-account' && !wayIn && (req.isNavigationRequest() || !SAFE_METHODS.has(req.method().toUpperCase()));
}

/** A logged-in session (cookies + local storage) to start a context with. */
export type SessionState = Exclude<NonNullable<Parameters<Browser['newContext']>[0]>['storageState'], string | undefined>;

/** A page as the crawler sees it, rendered by the browser (for logged-in discovery). */
export interface RenderedPage {
  status: number;
  finalUrl: string;
  contentType: string;
  body: string | null;
  headers: Record<string, string>;
  error?: string;
}

export interface NetworkEntry {
  /** Milliseconds since the page started loading. */
  at: number;
  url: string;
  method: string;
  type: string;
  /** HTTP status; 0 when the request failed without a response (then `failure` says why). */
  status: number;
  /** Request duration in ms, when the browser reports timing. */
  ms: number | null;
  failure?: string;
}

export interface ConsoleEntry {
  at: number;
  type: 'error' | 'warning' | 'pageerror';
  text: string;
}

/** Evidence kept per page for the report's Console / Network panel (capped), and the site's
 *  own API calls per page. */
export const EVIDENCE_LIMITS = { network: 250, console: 80, api: 100 };

export interface PageCapture {
  consoleErrors: string[];
  scriptErrors: ScriptErrors;
  failedRequests: { url: string; status: number }[];
  requests: { url: string; method: string; resourceType: string }[];
  mainStatus: number | null;
  mainHeaders: Record<string, string>;
  network: NetworkEntry[];
  console: ConsoleEntry[];
  /** The site's own fetch / XHR calls (see api-capture.ts). */
  api: ApiCall[];
}

export interface Viewport {
  name: string;
  width: number;
  height: number;
}

export const VIEWPORTS: Viewport[] = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1280, height: 800 },
];

export interface Screen extends Viewport {
  group: 'phone' | 'tablet' | 'desktop';
  label: string;
}

/** Every screen size the responsive check measures (rulebook § responsive), smallest first.
 *  Widths drive CSS media queries, so layout bugs show at these sizes; real-device rendering
 *  (Safari, touch) is a separate check. */
export const SCREENS: Screen[] = [
  { name: 'phone-320', width: 320, height: 640, group: 'phone', label: 'Small phone' },
  { name: 'phone-360', width: 360, height: 780, group: 'phone', label: 'Android' },
  { name: 'phone-375', width: 375, height: 667, group: 'phone', label: 'iPhone SE' },
  { name: 'phone-390', width: 390, height: 844, group: 'phone', label: 'iPhone 15' },
  { name: 'phone-430', width: 430, height: 932, group: 'phone', label: 'iPhone Pro Max' },
  { name: 'phone-landscape', width: 844, height: 390, group: 'phone', label: 'Phone landscape' },
  { name: 'tablet-768', width: 768, height: 1024, group: 'tablet', label: 'iPad portrait' },
  { name: 'tablet-1024', width: 1024, height: 768, group: 'tablet', label: 'iPad landscape' },
  { name: 'desktop-1280', width: 1280, height: 800, group: 'desktop', label: 'Laptop' },
  { name: 'desktop-1440', width: 1440, height: 900, group: 'desktop', label: 'Desktop' },
  { name: 'desktop-1920', width: 1920, height: 1080, group: 'desktop', label: 'Full HD' },
];

// A service worker answers requests the context's route never sees: registration is blocked as Playwright's serviceWorkers 'block' does,
// but not read in an opaque-origin frame (a sandboxed ad), where reading navigator.serviceWorker throws and none can register anyway.
const blockServiceWorkers = inPage(() => {
  if (self.origin === 'null' || !navigator.serviceWorker) return;
  (navigator.serviceWorker as { register: unknown }).register = async () => console.warn('Service Worker registration blocked by Proov');
});

/** Browser engines Proov can test with. Chromium does every check; Safari's engine (WebKit) and
 *  Firefox re-check the key pages for engine-only failures. */
export type Engine = 'chromium' | 'webkit' | 'firefox';
export const ENGINE_NAME: Record<Engine, string> = { chromium: 'Chrome (Chromium)', webkit: 'Safari (WebKit)', firefox: 'Firefox' };
const LAUNCHER = { chromium, webkit, firefox };
// Each engine identifies as its real browser (sites serve engine-specific code), plus ProovBot.
export const ENGINE_USER_AGENT: Readonly<Record<Engine, string>> = {
  chromium: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 ProovBot/0.1',
  webkit: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1 ProovBot/0.1',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0 ProovBot/0.1',
};

export interface ContextOptions {
  locale?: string;
  viewport?: Viewport;
  /** Allow localhost/private targets (local development of your own site only). */
  allowPrivate?: boolean;
  userAgent?: string;
  /** Start logged in: the context gets these cookies and local storage. Requests that would
   *  end the session (logout URLs) are then blocked, and so are page loads of plain links that
   *  change data (…/cancel, …/delete), so a logged-in test can never press them. */
  storageState?: SessionState;
  /** Getting into the app: a chooser's link that switches the account is how the account gets in, so it is
   *  followed; pages that end the session or change data stay blocked. */
  wayIn?: boolean;
  /** Headers for the site's own requests only (its host and subdomains): the firewall bypass
   *  header and the staging password. Third-party requests never carry them. */
  siteHeaders?: { site: string; headers: Record<string, string> };
  /** A phone: touch, mobile viewport rules (Chromium and WebKit only). */
  mobile?: boolean;
  /** Record a video of every page of the context into this folder (evidence runs only). */
  recordVideoDir?: string;
  /** The visitor's device settings: dark mode, "reduce motion". */
  colorScheme?: 'light' | 'dark';
  reducedMotion?: 'reduce' | 'no-preference';
  /** The visitor's clock (IANA zone, e.g. "Asia/Riyadh"); UTC when left out, whatever the
   *  host's clock, so runs compare and the report's "timezone: UTC" holds. */
  timezoneId?: string;
}

/** The browsers opened by one scan (inBrowserScope): when the scan runs past its time limit the
 *  worker closes them all (closeBrowsers), so a page stuck in a script that never ends cannot hold
 *  a worker for ever. Every browser opened inside the scan joins it, however deep the call. */
const scanBrowsers = new AsyncLocalStorage<Set<BrowserSession>>();

export function inBrowserScope<T>(browsers: Set<BrowserSession>, work: () => Promise<T>): Promise<T> {
  return scanBrowsers.run(browsers, work);
}

/** The browsers of the scan running here, if any. */
export const browsersInScope = (): Set<BrowserSession> | undefined => scanBrowsers.getStore();

const activityOf = new WeakMap<Set<BrowserSession>, () => void>();

/** Called on every request a browser in `browsers` makes: how a watchdog tells a slow step from a stuck one. */
export function onBrowserActivity(browsers: Set<BrowserSession>, fn: () => void): void {
  activityOf.set(browsers, fn);
}

const refused = new WeakSet<Set<BrowserSession>>();

/** From now on no browser of this scan opens or makes a session: nothing can reach the site after a stop. */
export function refuseBrowsers(browsers: Set<BrowserSession>): void {
  refused.add(browsers);
}

const STOPPED = 'the scan was stopped';
const NEW_CONTEXT_MS = 60_000;

/** A browser that cannot make a new session must fail, not hang what asked (a saved login opens a page to restore). */
async function limited(opening: Promise<BrowserContext>, engine: Engine): Promise<BrowserContext> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const over = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`the ${engine} browser did not open a session within ${NEW_CONTEXT_MS / 1000}s`)), NEW_CONTEXT_MS);
  });
  try {
    return await Promise.race([opening, over]);
  } catch (e) {
    opening.then((late) => late.close()).catch(() => {});
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** Closes every browser in `browsers`, each given `ms`; returns how many did not close in time. */
export async function closeBrowsers(browsers: Set<BrowserSession>, ms = 15_000): Promise<number> {
  const closed = await Promise.all(
    [...browsers].map((b) =>
      Promise.race([
        b.close().then(
          () => true,
          (e: unknown) => {
            console.error(`[browser] closing a ${b.engine} browser failed: ${(e as Error).message}`);
            return false;
          },
        ),
        new Promise<boolean>((r) => setTimeout(() => r(false), ms).unref()),
      ]),
    ),
  );
  return closed.filter((ok) => !ok).length;
}

/** Chromium keeps its own sandbox on (it needs a user other than root). WebRTC sends UDP, which no proxy carries, so
 *  both engines send none outside the proxy; Firefox also proxies this machine's own names, as Chromium's bypass does. */
const LAUNCH_EXTRAS: Record<Engine, Parameters<(typeof chromium)['launch']>[0]> = {
  chromium: { chromiumSandbox: true, args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp'] },
  firefox: { firefoxUserPrefs: { 'network.proxy.allow_hijacking_localhost': true, 'media.peerconnection.ice.proxy_only': true } },
  webkit: {},
};
/** Chromium skips a proxy for loopback names unless told otherwise. */
const PROXY_BYPASS: Partial<Record<Engine, string>> = { chromium: '<-loopback>' };


/** The page a request comes from, or null (a service worker's has none). */
function pageOf(req: Request): Page | null {
  try {
    return req.frame().page();
  } catch {
    return null;
  }
}

const MAX_HOPS = 20;

/** A request with the site's secrets, sent so that no hop off the site gets them. A browser sends headers added to a
 *  request on along its redirects, and Playwright routes none of those hops, so a read's redirects are followed here
 *  first: one that leaves the site sends the browser straight there without them; one that stays on the site is then
 *  taken by the browser itself, so the page keeps its own address. A write is sent once, and its redirect is followed
 *  by the browser without them. */
async function sendWithSecrets(route: Route, req: Request, site: { site: string; headers: Record<string, string> }): Promise<void> {
  const headersFor = (url: string) => ({ ...req.headers(), ...(carriesSiteSecrets(url, site.site) ? site.headers : {}) });
  let url = req.url();
  let response = await route.fetch({ headers: headersFor(url), maxRedirects: 0 });
  if (!SAFE_METHODS.has(req.method().toUpperCase())) return route.fulfill({ response });
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    const location = response.headers()['location'];
    if (response.status() < 300 || response.status() >= 400 || !location) break;
    const next = new URL(location, url).toString();
    if (!carriesSiteSecrets(next, site.site)) return route.fulfill({ response, headers: { ...response.headers(), location: next } });
    url = next;
    response = await route.fetch({ url, headers: headersFor(url), maxRedirects: 0 });
  }
  return url === req.url() ? route.fulfill({ response }) : route.continue({ headers: headersFor(req.url()) });
}

/** Opens `url` as a scan opens a page: its markup, then up to 20 s for its files and 6 s for its requests to go quiet.
 *  A page still loading after that is measured as a visitor finds it then, so neither wait running out is a failure. */
export async function openPage(page: Page, url: string): Promise<Response | null> {
  const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.waitForLoadState('load', { timeout: 20_000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {});
  return res;
}

export class BrowserSession {
  private browser: Browser | null = null;
  /** Every context that may not reach private addresses sends all it requests through this. */
  private egress: EgressProxy | null = null;
  private scope: Set<BrowserSession> | undefined;

  constructor(readonly engine: Engine = 'chromium') {}

  /** Starts the browser; a launch that does not finish in `timeoutMs` fails instead of waiting on
   *  (Playwright's own default is three minutes; a busy machine or a missing library can hang it). */
  async open(opts: { timeoutMs?: number } = {}): Promise<void> {
    const scope = scanBrowsers.getStore();
    if (scope && refused.has(scope)) throw new Error(STOPPED);
    this.egress ??= await startEgressProxy();
    try {
      this.browser = await LAUNCHER[this.engine].launch({ headless: true, timeout: opts.timeoutMs ?? 60_000, ...LAUNCH_EXTRAS[this.engine] });
    } catch (e) {
      await this.egress.close();
      this.egress = null;
      throw e;
    }
    if (scope) this.scope = scope;
    this.scope?.add(this);
    // A stop while it was starting found nothing to close.
    if (scope && refused.has(scope)) {
      await this.close();
      throw new Error(STOPPED);
    }
  }

  get isOpen(): boolean {
    return this.browser !== null;
  }

  /** Open and still running (a browser that crashed is open but no longer connected). */
  get isConnected(): boolean {
    return this.browser?.isConnected() ?? false;
  }

  /** Why this browser cannot open a page, or null when it can: a browser can start and still hang on every page. */
  async pageProblem(ms = 30_000): Promise<string | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const trying = (async (): Promise<null> => {
      const ctx = await this.newContext({ allowPrivate: true });
      await ctx.newPage();
      await ctx.close();
      return null;
    })();
    const over = new Promise<string>((resolve) => {
      timer = setTimeout(() => resolve(`it did not open a page within ${ms / 1000}s`), ms);
    });
    try {
      return await Promise.race([trying, over]);
    } catch (e) {
      return (e as Error).message.split('\n')[0] || 'it could not open a page';
    } finally {
      clearTimeout(timer);
      trying.catch(() => {});
    }
  }

  /** Browser engine and version, for the report's run context (e.g. "Chromium 130.0.6723.31"). */
  version(): string | null {
    return this.browser ? `${{ chromium: 'Chromium', webkit: 'WebKit', firefox: 'Firefox' }[this.engine]} ${this.browser.version()}` : null;
  }

  /** Fresh, isolated context (no shared cookies/storage between pages, scans or customers). */
  async newContext(opts: ContextOptions = {}): Promise<BrowserContext> {
    if (!this.browser || !this.egress) throw new Error('session not open');
    if (this.scope && refused.has(this.scope)) throw new Error(STOPPED);
    const v = opts.viewport ?? VIEWPORTS[2]!;
    const bypass = PROXY_BYPASS[this.engine];
    const egress = opts.allowPrivate ? {} : { proxy: { server: this.egress.url, ...(bypass ? { bypass } : {}) } };
    const opening = this.browser.newContext({
      ...egress,
      locale: opts.locale ?? 'en',
      viewport: { width: v.width, height: v.height },
      userAgent: opts.userAgent ?? ENGINE_USER_AGENT[this.engine],
      acceptDownloads: false,
      ...(opts.mobile && this.engine !== 'firefox' ? { isMobile: true, hasTouch: true } : {}),
      ...(opts.storageState ? { storageState: opts.storageState } : {}),
      ...(opts.colorScheme ? { colorScheme: opts.colorScheme } : {}),
      ...(opts.reducedMotion ? { reducedMotion: opts.reducedMotion } : {}),
      timezoneId: opts.timezoneId ?? 'UTC',
      ...(opts.recordVideoDir ? { recordVideo: { dir: opts.recordVideoDir, size: { width: 960, height: Math.round((960 * v.height) / v.width) } } } : {}),
    });
    const ctx = await limited(opening, this.engine);
    await ctx.addInitScript(blockServiceWorkers);
    const scope = this.scope;
    if (scope) ctx.on('request', () => activityOf.get(scope)?.());
    // Popups/new tabs opened by the page are closed immediately.
    ctx.on('page', (p) => {
      void p
        .opener()
        .then((o) => (o ? p.close() : undefined))
        .catch(() => {});
    });
    // The pages Proov opens itself. A tab a page opens (a link or a form with target=_blank, window.open) has none of
    // the guards a test sets on its own page, so whatever it asks for is refused before it is sent, and it is closed.
    const ours = new WeakSet<Page>();
    const openPage = ctx.newPage.bind(ctx);
    ctx.newPage = async () => {
      const page = await openPage();
      ours.add(page);
      return page;
    };
    const loggedIn = !!opts.storageState;
    const site = opts.siteHeaders && Object.keys(opts.siteHeaders.headers).length ? opts.siteHeaders : null;
    await ctx.route('**/*', safeRoute(async (route) => {
      const req = route.request();
      const from = pageOf(req);
      if (!from || !ours.has(from)) {
        if (from) void from.close().catch(() => undefined);
        return route.abort('blockedbyclient');
      }
      const u = req.url();
      if (!/^https?:/i.test(u)) return route.continue();
      try {
        if (!opts.allowPrivate && isPrivateOrReservedHost(new URL(u).hostname)) return route.abort('blockedbyclient');
      } catch {
        /* not a URL — let it through */
      }
      if (loggedIn && blockedWhileLoggedIn(req, opts.wayIn === true)) return route.abort('blockedbyclient');
      if (site && carriesSiteSecrets(u, site.site)) return sendWithSecrets(route, req, site);
      return route.continue();
    }));
    return ctx;
  }

  /** Load one page in `ctx` and return its rendered HTML (links added by scripts included). */
  async render(ctx: BrowserContext, url: string): Promise<RenderedPage> {
    const page = await ctx.newPage();
    page.on('dialog', (d) => void d.dismiss().catch(() => {}));
    try {
      const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      const headers: Record<string, string> = (await res?.allHeaders().catch(() => ({}))) ?? {};
      const contentType = headers['content-type'] ?? '';
      const body = /html/i.test(contentType || 'text/html') ? await page.content() : null;
      return { status: res?.status() ?? 0, finalUrl: page.url(), contentType, body, headers };
    } catch (e) {
      return { status: 0, finalUrl: url, contentType: '', body: null, headers: {}, error: ((e as Error).message ?? String(e)).split('\n')[0] || 'browser error' };
    } finally {
      await page.close().catch(() => {});
    }
  }

  /** Load a page with capture attached. Returns the page + a live capture object. */
  async loadWithCapture(ctx: BrowserContext, url: string): Promise<{ page: Page; capture: PageCapture }> {
    const page = await ctx.newPage();
    const capture: PageCapture = {
      consoleErrors: [],
      scriptErrors: await watchErrors(page),
      failedRequests: [],
      requests: [],
      mainStatus: null,
      mainHeaders: {},
      network: [],
      console: [],
      api: [],
    };
    const t0 = Date.now();
    const since = () => Date.now() - t0;
    const log = (type: ConsoleEntry['type'], text: string) => {
      if (capture.console.length < EVIDENCE_LIMITS.console) capture.console.push({ at: since(), type, text: text.slice(0, 1000) });
    };
    const net = (r: Request, status: number, failure?: string) => {
      if (capture.network.length >= EVIDENCE_LIMITS.network) return;
      const t = r.timing();
      capture.network.push({
        at: since(),
        url: r.url().slice(0, 600),
        method: r.method(),
        type: r.resourceType(),
        status,
        ms: t.responseEnd >= 0 ? Math.round(t.responseEnd) : null,
        ...(failure ? { failure } : {}),
      });
    };
    page.on('dialog', (d) => void d.dismiss().catch(() => {}));
    page.on('console', (m) => {
      if (m.type() === 'error') {
        capture.consoleErrors.push(m.text());
        log('error', m.text());
      } else if (m.type() === 'warning') log('warning', m.text());
    });
    page.on('pageerror', (e) => log('pageerror', e.stack ?? e.message));
    page.on('requestfinished', (r) => {
      void r.response().then(
        (res) => net(r, res?.status() ?? 0),
        () => net(r, 0, 'no response'),
      );
      if (capture.api.length < EVIDENCE_LIMITS.api) {
        apiCallOf(r, url).then(
          (c) => void (c && capture.api.length < EVIDENCE_LIMITS.api && capture.api.push(c)),
          // The page closed before the answer could be read: that call is simply not recorded.
          () => undefined,
        );
      }
    });
    page.on('requestfailed', (r) => net(r, 0, r.failure()?.errorText ?? 'failed'));
    page.on('request', (r) => {
      if (capture.requests.length < 2000) capture.requests.push({ url: r.url(), method: r.method(), resourceType: r.resourceType() });
    });
    page.on('response', (r) => {
      const s = r.status();
      if (s >= 400) capture.failedRequests.push({ url: r.url(), status: s });
    });
    const res = await openPage(page, url);
    capture.mainStatus = res?.status() ?? null;
    capture.mainHeaders = (await res?.allHeaders().catch(() => ({}))) ?? {};
    return { page, capture };
  }

  /** Closes the browser. One that does not close within 15 s (wedged) is left behind rather than
   *  holding the scan; the worker's process ends it with the scan. */
  async close(): Promise<void> {
    this.scope?.delete(this);
    const b = this.browser;
    this.browser = null;
    const egress = this.egress;
    this.egress = null;
    await egress?.close();
    if (!b) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const closing = b.close();
    await Promise.race([
      closing,
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          console.warn(`[browser] a ${this.engine} browser did not close within 15 s; going on without waiting for it`);
          closing.catch(() => {});
          resolve();
        }, 15_000);
      }),
    ]);
    clearTimeout(timer);
  }

  /** Replace a wedged browser with a fresh one. The old one gets 15 s to close; the new one
   *  is launched either way, so the scan continues. */
  async restart(): Promise<void> {
    const old = this.browser;
    this.browser = null;
    if (old) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        old.close().catch((e: unknown) => console.warn(`[browser] closing a wedged browser failed: ${(e as Error).message}`)),
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            console.warn('[browser] wedged browser did not close within 15 s; launching a new one');
            resolve();
          }, 15_000);
        }),
      ]);
      clearTimeout(timer);
    }
    await this.open();
  }
}

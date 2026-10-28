// Browser session — a thin wrapper over Playwright that captures what we need for evidence
// (console errors, failed requests) and always uses a fresh, isolated context per scan.

import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';

export interface PageCapture {
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: { url: string; status: number }[];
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

export class BrowserSession {
  private browser: Browser | null = null;

  async open(): Promise<void> {
    this.browser = await chromium.launch({ headless: true });
  }

  /** Fresh, isolated context (no shared cookies/storage between scans or customers). */
  async newContext(opts: { locale?: string; viewport?: Viewport } = {}): Promise<BrowserContext> {
    if (!this.browser) throw new Error('session not open');
    const v = opts.viewport ?? VIEWPORTS[2]!;
    return this.browser.newContext({
      locale: opts.locale ?? 'en',
      viewport: { width: v.width, height: v.height },
      userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)',
    });
  }

  /** Load a page with capture attached. Returns the page + a live capture object. */
  async loadWithCapture(ctx: BrowserContext, url: string): Promise<{ page: Page; capture: PageCapture }> {
    const page = await ctx.newPage();
    const capture: PageCapture = { consoleErrors: [], pageErrors: [], failedRequests: [] };
    page.on('console', (m) => {
      if (m.type() === 'error') capture.consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => capture.pageErrors.push(e.message));
    page.on('response', (r) => {
      const s = r.status();
      if (s >= 400) capture.failedRequests.push({ url: r.url(), status: s });
    });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    return { page, capture };
  }

  async close(): Promise<void> {
    await this.browser?.close();
    this.browser = null;
  }
}

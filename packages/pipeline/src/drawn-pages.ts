// A site whose pages are drawn by scripts has almost no links in its HTML, so a crawler that reads HTML finds one
// page. Such a site is crawled again in a browser, which sees the links the scripts draw.
import { BrowserSession, type ContextOptions, type RenderedPage } from '@proov/browser';
import { crawlSite, siteLinks, type CrawlOptions, type CrawlResult } from '@proov/crawler';
import { FEW_LINKS, isPasswordWall } from '@proov/profiler';

/** The crawl again in a browser when the home page's HTML holds almost no links and the page a browser draws holds
 *  more; null when the first crawl already saw the site, or could not have been helped. */
export async function crawlDrawn(startUrl: string, first: CrawlResult, opts: CrawlOptions, ctxOpts: ContextOptions): Promise<CrawlResult | null> {
  const home = first.pages.find((p) => p.foundBy === 'start');
  if (!home || home.status !== 200 || !home.html || isPasswordWall(home.html)) return null;
  if (home.links.length >= FEW_LINKS || first.pages.length >= (opts.maxPages ?? Infinity)) return null;
  const browser = new BrowserSession();
  await browser.open();
  try {
    const ctx = await browser.newContext(ctxOpts);
    const drawn = await browser.render(ctx, home.finalUrl);
    if (!drawn.body || siteLinks(drawn.body, drawn.finalUrl, startUrl).length <= home.links.length) return null;
    // The home page is drawn already: the crawl starts from it rather than loading it again.
    const render = (url: string): Promise<RenderedPage> => (url === home.url || url === home.finalUrl ? Promise.resolve(drawn) : browser.render(ctx, url));
    return await crawlSite(startUrl, { ...opts, fetchPage: render });
  } finally {
    await browser.close().catch((e: unknown) => console.warn(`[crawl] the browser for drawn pages did not close: ${(e as Error).message}`));
  }
}

// Text drawn over text, a loading indicator that never goes away, and a page that will not scroll
// or jumps back — each on a page that has the bug and on pages that only look like it.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkBackButton } from './back-button.js';
import { checkResponsive } from './responsive.js';
import { checkScrolling } from './scrolling.js';
import { SCREENS, BrowserSession } from './session.js';
import { checkStuckLoading } from './stuck-loading.js';

const doc = (body: string, head = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title><style>body{margin:0;font:16px/1.4 sans-serif;background:#fff}${head}</style></head><body>${body}</body></html>`;
const VIEWPORT_TAG = '<meta name="viewport" content="width=device-width, initial-scale=1">';
const withTag = (tag: string, body: string) => doc(body).replace(VIEWPORT_TAG, tag);
const tall = '<main>' + Array.from({ length: 80 }, (_, i) => `<p>Paragraph number ${i} of a long page.</p>`).join('') + '</main>';

const PAGES: Record<string, string> = {
  // Overlap
  '/overlap': doc('<div style="position:relative;height:60px"><h2 style="position:absolute;top:0;margin:0">Summer collection</h2><span style="position:absolute;top:4px;left:20px">Free shipping today</span></div><p>Rest of the page.</p>'),
  '/overlap-below': doc(`${tall}<div style="position:relative;height:60px"><b style="position:absolute;top:0">Total amount due</b><i style="position:absolute;top:2px;left:15px">Including taxes</i></div>`),
  '/chip': doc('<div style="position:relative;height:60px"><p style="margin:0">Order number and status</p><span style="position:absolute;top:0;left:10px;background:#eee">Shipped today</span></div>'),
  '/sticky': doc(`<header style="position:sticky;top:0;background:#fff;height:40px">Site header title</header>${tall}`),
  '/clipped': doc('<div style="width:80px;overflow:hidden;white-space:nowrap">A very long label that is cut off</div><div style="margin-top:-18px;margin-left:100px">Other text here</div>'),
  '/plain': doc(tall),
  '/closed-details': doc('<details><summary>Instructions</summary><ul style="margin:-22px 0 0 15px"><li>Expand the section below to start</li></ul></details><details><summary>Enter your data here</summary><p>Fields</p></details>'),
  '/chip-inside': doc('<p style="position:relative">Invoices this week <span style="position:absolute;left:40px;top:0;background:#fff4d6">Unpaid 3</span></p>'),
  '/popup': doc('<div style="position:relative;height:120px"><p style="margin:0;padding:8px">Examples of Bugs</p><div style="position:absolute;top:0;left:10px;background:#fff;border:1px solid #0aa;padding:4px"><p style="margin:0">Click start to begin the tutorial</p></div></div>'),
  // Sized to the window the page opened in, once; and a box that is too wide on any phone.
  '/sized-at-load': doc('<canvas id="c" style="display:block;height:10px"></canvas><p>Tutorial overlay</p><script>c.style.width = innerWidth + "px"</script>'),
  '/too-wide': doc('<div style="width:600px">A box too wide for a phone</div>'),
  // The same, named by its script after it loads; still loading after the scan's waits (a picture never answered); one tab only.
  '/sized-at-load-named-later': doc('<canvas id="c" style="display:block;height:10px"></canvas><script>c.style.width = innerWidth + "px"; addEventListener("load", () => setTimeout(() => { document.title = "Combination Pliers"; }, 1500))</script>'),
  '/sized-at-load-never-loads': doc('<canvas id="c" style="display:block;height:10px"></canvas><img src="/never-answered.png" alt="Tool"><script>c.style.width = innerWidth + "px"</script>'),
  '/too-wide-once': doc('<div style="width:600px">A box too wide for a phone</div>'),
  // Laid out by a phone at a desktop width and shrunk to fit: no viewport tag, or one with its own width.
  '/no-viewport-tag': withTag('', '<div style="width:876px">A box wider than a phone</div>'),
  '/fixed-width-tag': withTag('<meta name="viewport" content="width=1024">', '<div style="width:876px">A box wider than a phone</div>'),
  '/no-viewport-tag-wide': withTag('', '<div style="width:1500px">A box wider than a laptop</div>'),
  // Laid out at the device width: zoomed out to fit when the zoom is free, scrolled sideways when it is held at 1.
  ...Object.fromEntries(
    [
      ['zoom-free', 'width=device-width'],
      ['zoom-max', 'width=device-width, maximum-scale=1'],
      ['scale-half', 'width=device-width, initial-scale=0.5'],
      ['zoom-held', 'width=device-width, user-scalable=no'],
      ['zoom-min', 'width=device-width, minimum-scale=1'],
      ['scale-only', 'initial-scale=1.0'],
    ].map(([name, tag]) => [`/${name}`, withTag(`<meta name="viewport" content="${tag}">`, '<div style="width:876px">A box wider than a phone</div>')]),
  ),
  '/overlap-zoom-free': withTag('<meta name="viewport" content="width=device-width">', '<div style="width:876px">A box wider than a phone</div><div style="position:relative;height:60px"><h2 style="position:absolute;top:0;margin:0">Summer collection</h2><span style="position:absolute;top:4px;left:20px">Free shipping today</span></div>'),
  // A slider that sets its labels again after a resize, and a banner that is wide for a moment.
  '/moves-after-resize': doc('<div style="position:relative;height:60px"><span style="position:absolute;top:0;left:0">Price from 1 to 100</span><span id="m" style="position:absolute;top:0;left:300px">Highest price 100</span></div><script>addEventListener("resize", () => { m.style.left = "10px"; setTimeout(() => { m.style.left = "300px"; }, 300); })</script>'),
  '/wide-after-resize': doc('<div id="w" style="width:100px">Banner text here</div><script>addEventListener("resize", () => { w.style.width = "3000px"; setTimeout(() => { w.style.width = "100px"; }, 300); })</script>'),
  // Loading
  '/spinner-forever': doc('<main><div class="spinner" style="width:40px;height:40px;border:4px solid #ccc"></div><p>Customers</p></main>'),
  '/spinner-goes': doc('<main><div id="s" class="loading" style="width:40px;height:40px">Loading...</div><p>Customers</p></main><script>setTimeout(() => document.getElementById("s").remove(), 500)</script>'),
  '/text-forever': doc('<main><p>Please wait…</p></main>'),
  // Scrolling
  '/locked': doc(tall, 'html,body{overflow:hidden;height:100%}'),
  '/snaps-back': doc(`${tall}<script>addEventListener('scroll', () => setTimeout(() => scrollTo(0, 0), 300))</script>`),
  '/dialog': doc(`${tall}<div role="dialog" aria-modal="true" style="position:fixed;inset:20%;background:#fff">Accept cookies</div>`, 'html,body{overflow:hidden;height:100%}'),
  '/short': doc('<p>Short page.</p>'),
  // Back button
  '/trap': doc('<p>Offer</p><script>history.pushState({}, "", "#offer"); history.pushState({}, "", "#offer2")</script>'),
  '/moves-once': doc('<p>App</p><script>history.pushState({}, "", "/moves-once?tab=home")</script>'),
  // Controls
  '/controls': doc('<nav><a href="/">Home</a> <a href="/shop">Shop</a></nav><button>Add to cart</button><button aria-label="Open menu">☰</button><button style="display:none">Hidden</button><input placeholder="Search products"><a href="/2">2</a>'),
};

let server: Server;
let base = '';
const session = new BrowserSession();

beforeAll(async () => {
  const opened = new Set<string>();
  server = createServer((req, res) => {
    const path = req.url ?? '';
    if (path === '/never-answered.png') return;
    if (path === '/too-wide-once' && opened.has(path)) return void res.writeHead(302, { location: '/short' }).end();
    opened.add(path);
    const page = PAGES[path];
    res.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(page ?? '');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  server.closeAllConnections();
  server.close();
});

async function on<T>(path: string, run: (page: Awaited<ReturnType<Awaited<ReturnType<BrowserSession['newContext']>>['newPage']>>, url: string) => Promise<T>): Promise<T> {
  const ctx = await session.newContext({ allowPrivate: true });
  try {
    const page = await ctx.newPage();
    await page.goto(base + path, { waitUntil: 'domcontentloaded' });
    return await run(page, page.url());
  } finally {
    await ctx.close();
  }
}

const phoneAndDesktop = SCREENS.filter((s) => s.name === 'phone-390' || s.name === 'desktop-1280');
const overlaps = (path: string) => on(path, async (page) => (await checkResponsive(page, phoneAndDesktop)).candidates.filter((c) => c.ruleId === 'layout-text-overlap'));

describe('text drawn over text', () => {
  it('two texts on top of each other are reported per device group, also below the fold', async () => {
    const found = await overlaps('/overlap');
    expect(found.map((c) => c.viewport).sort()).toEqual(['desktop', 'mobile']);
    expect(found[0]!.detail).toMatch(/: "(Summer collection|Free shipping today)" is drawn over "(Summer collection|Free shipping today)" \(at \d+, \d+\)\.$/);
    expect(await overlaps('/overlap-below')).not.toEqual([]);
  }, 60_000);

  it('a chip with its own background, a sticky header, clipped text and a plain page are not overlap', async () => {
    for (const path of ['/chip', '/chip-inside', '/sticky', '/clipped', '/plain', '/popup', '/closed-details']) expect(await overlaps(path), path).toEqual([]);
  }, 60_000);

  it('a page too wide on a phone is reported as a phone opens it; one only the resize made wide is not', async () => {
    const wide = async (path: string) => (await on(path, async (page) => (await checkResponsive(page, phoneAndDesktop)).candidates)).filter((c) => c.ruleId === 'responsive-overflow');
    expect(await wide('/sized-at-load')).toEqual([]);
    expect(await wide('/too-wide')).toEqual([expect.objectContaining({ viewport: 'mobile', detail: 'iPhone 15 390×844: page is 600px wide (widest element: div)' })]);
  }, 60_000);

  it('the new tab waits for the name a script gives the page after it loads', async () => {
    const named = await on('/sized-at-load-named-later', async (page) => {
      await expect.poll(() => page.title(), { timeout: 5_000 }).toBe('Combination Pliers');
      return (await checkResponsive(page, phoneAndDesktop)).candidates;
    });
    expect(named.filter((c) => c.ruleId === 'responsive-overflow')).toEqual([]);
  }, 60_000);

  it('the new tab measures a page still loading once the scan has waited, as the scan does', async () => {
    const loading = await on('/sized-at-load-never-loads', async (page) => (await checkResponsive(page, phoneAndDesktop)).candidates);
    expect(loading.filter((c) => c.ruleId === 'responsive-overflow')).toEqual([]);
  }, 90_000);

  it('a width the new tab cannot confirm, as it shows another page, is for review, not a bug', async () => {
    const found = (await on('/too-wide-once', async (page) => (await checkResponsive(page, phoneAndDesktop)).candidates)).filter((c) => c.ruleId === 'responsive-overflow');
    expect(found).toEqual([expect.objectContaining({ viewport: 'mobile', needsReview: true })]);
    expect(found[0]!.detail).toContain(`a new tab showed ${base}/short`);
  }, 60_000);

  it('a page a phone shrinks to fit (no viewport tag, or a fixed width) is measured on desktop screens only', async () => {
    const wide = async (path: string) => (await on(path, async (page) => (await checkResponsive(page, phoneAndDesktop)).candidates)).filter((c) => c.ruleId === 'responsive-overflow').map((c) => c.viewport);
    expect(await wide('/no-viewport-tag')).toEqual([]);
    expect(await wide('/fixed-width-tag')).toEqual([]);
    expect(await wide('/no-viewport-tag-wide')).toEqual(['desktop']);
  }, 60_000);

  it('a page wider than a phone scrolls sideways only when its tag holds the zoom at 1; its text is still measured there', async () => {
    const wide = async (path: string) => (await on(path, async (page) => (await checkResponsive(page, phoneAndDesktop)).candidates)).filter((c) => c.ruleId === 'responsive-overflow').map((c) => c.viewport);
    for (const path of ['/zoom-free', '/zoom-max', '/scale-half']) expect(await wide(path), path).toEqual([]);
    for (const path of ['/zoom-held', '/zoom-min', '/scale-only']) expect(await wide(path), path).toEqual(['mobile']);
    expect((await overlaps('/overlap-zoom-free')).map((c) => c.viewport).sort()).toEqual(['desktop', 'mobile']);
  }, 60_000);

  it('text a script moves apart just after a resize, and a box wide only for a moment, are not reported', async () => {
    expect(await overlaps('/moves-after-resize')).toEqual([]);
    const wide = await on('/wide-after-resize', async (page) => (await checkResponsive(page, phoneAndDesktop)).candidates);
    expect(wide.filter((c) => c.ruleId === 'responsive-overflow')).toEqual([]);
  }, 60_000);
});

describe('the Back button', () => {
  it('a page that fills the history so Back stays on it is reported, seen in two tabs', async () => {
    const found = await on('/trap', (page, url) => checkBackButton(page, url));
    expect(found).toEqual([expect.objectContaining({ ruleId: 'ui-back-button-trapped', reproductions: 2 })]);
    expect(found[0]!.detail).toBe('Opened fresh, the page put 2 entries of its own in the browser history; pressing Back left the visitor on the same page.');
  }, 60_000);

  it('a page Back leaves is reloaded for the next checks; a plain page costs nothing', async () => {
    const moved = await on('/moves-once', async (page, url) => ({ found: await checkBackButton(page, url), at: page.url() }));
    expect(moved.found).toEqual([]);
    // Loaded again: the page is as it opens (its script moved it to its tab again).
    expect(moved.at).toBe(`${base}/moves-once?tab=home`);
    expect(await on('/plain', (page, url) => checkBackButton(page, url))).toEqual([]);
  }, 60_000);
});

describe('the controls a visitor sees', () => {
  it('are listed by label at the iPhone and laptop sizes only, hidden ones and bare numbers left out', async () => {
    const screens = await on('/controls', async (page) => (await checkResponsive(page)).screens);
    const listed = screens.filter((x) => x.controls).map((x) => x.name);
    expect(listed).toEqual(['phone-390', 'desktop-1280']);
    expect(screens.find((x) => x.name === 'desktop-1280')!.controls).toEqual(['Home', 'Shop', 'Add to cart', 'Open menu', 'Search products']);
  }, 60_000);
});

describe('a loading indicator that never goes away', () => {
  const times = { afterMs: 1500, secondLookMs: 1000 };
  it('a spinner or "Please wait" still there later is reported, seen on two loads', async () => {
    const spinner = await on('/spinner-forever', (page, url) => checkStuckLoading(page, url, times));
    expect(spinner).toEqual([expect.objectContaining({ ruleId: 'ui-stuck-loading', reproductions: 2, locator: 'div.spinner' })]);
    const text = await on('/text-forever', (page, url) => checkStuckLoading(page, url, times));
    expect(text[0]?.detail).toMatch(/^Still showing \d+ s after the page started loading: "Please wait…"\.$/);
  }, 60_000);

  it('one that goes away gives nothing', async () => {
    expect(await on('/spinner-goes', (page, url) => checkStuckLoading(page, url, times))).toEqual([]);
  }, 30_000);
});

describe('scrolling', () => {
  it('a page locked from scrolling, and one that snaps back to the top, are reported on two loads', async () => {
    const locked = await on('/locked', (page, url) => checkScrolling(page, url));
    expect(locked).toEqual([expect.objectContaining({ ruleId: 'ui-page-wont-scroll', reproductions: 2 })]);
    expect(locked[0]!.detail).toMatch(/^The page is \d+px tall in a \d+px window, but neither the mouse wheel nor the End key moved it\.$/);
    const back = await on('/snaps-back', (page, url) => checkScrolling(page, url));
    expect(back).toEqual([expect.objectContaining({ ruleId: 'ui-scroll-jumps-back', reproductions: 2 })]);
  }, 60_000);

  it('a page that scrolls, a short page and an open dialog give nothing', async () => {
    for (const path of ['/plain', '/short', '/dialog']) expect(await on(path, (page, url) => checkScrolling(page, url)), path).toEqual([]);
  }, 60_000);
});

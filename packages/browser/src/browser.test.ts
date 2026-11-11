import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserSession, checkNonLatinContrast, checkResponsive, runBrowserDetectors, scanPageInBrowser } from './index.js';

const fileUrl = 'file://' + fileURLToPath(new URL('../../../bugzoo/p1-small/index.html', import.meta.url));

// These run a real headless Chromium, so give them room.
describe('browser detectors vs bug zoo P1', () => {
  it('catches accessibility, Arabic contrast and responsive issues HTML-only detectors miss', async () => {
    const candidates = await runBrowserDetectors(fileUrl, { locale: 'ar' });
    const ids = new Set(candidates.map((c) => c.ruleId));
    expect([...ids].some((id) => id.startsWith('a11y-'))).toBe(true);
    // the planted #bbb Arabic text — skipped by axe-core, caught by our checker
    expect(ids.has('a11y-contrast-non-latin')).toBe(true);
    // the 900px .wide element overflows the 390px mobile viewport
    expect(ids.has('responsive-overflow')).toBe(true);
  }, 90_000);
});

describe('page scan: screenshots, perf, dead clicks', () => {
  const session = new BrowserSession();
  beforeAll(async () => session.open(), 60_000);
  afterAll(async () => session.close());

  it('captures screenshots + metrics and finds the planted dead button', async () => {
    const r = await scanPageInBrowser(session, fileUrl, { locale: 'ar', allowPrivate: true, exercise: { envType: 'test' } });
    expect(r.error).toBeUndefined();
    expect(r.checkErrors).toEqual([]); // every check actually ran
    expect(r.shots.map((s) => s.viewport)).toEqual(['mobile', 'tablet', 'desktop', 'desktop-full']);
    expect(r.screens).toHaveLength(11); // every screen size measured
    expect(r.metrics).not.toBeNull();
    expect(r.elements.tested).toBeGreaterThan(0);
    expect(r.candidates.some((c) => c.ruleId === 'ui-dead-click' && c.reproductions === 2)).toBe(true);
    // element screenshots are attached as evidence
    expect(r.candidates.some((c) => c.shot && c.shot.length > 100)).toBe(true);
  }, 120_000);

  it('a page that never finishes hits the deadline and the session keeps working', async () => {
    const hang = 'data:text/html,<p>stuck</p><script>setTimeout(() => { while (true) {} }, 50)</script>';
    const r = await scanPageInBrowser(session, hang, { allowPrivate: true, deadlineMs: 4000 });
    expect(r.error).toMatch(/^page timed out after 4s during /);
    const next = await scanPageInBrowser(session, fileUrl, { allowPrivate: true, screenshots: false });
    expect(next.error).toBeUndefined();
  }, 90_000);

  it('reads the text a person sees, without what the page hides', async () => {
    const page = 'data:text/html,<h1>Todos</h1><section style="display:none"><label>{{todo.title}}</label></section><p>Nothing to do</p>';
    const r = await scanPageInBrowser(session, page, { allowPrivate: true, light: true, screenshots: false });
    expect(r.text).toBe('Todos Nothing to do');
    expect(r.shows).toBe('Todos Nothing to do');
  }, 60_000);

  it('does not flag Arabic text with good contrast', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    const page = await ctx.newPage();
    await page.setContent('<html lang="ar" dir="rtl"><body style="background:#fff"><p style="color:#222">نص واضح بتباين جيد</p><p style="color:#bbb">نص باهت</p></body></html>');
    const c = await checkNonLatinContrast(page);
    await ctx.close();
    expect(c).toHaveLength(1);
    expect(c[0]!.detail).toContain('نص باهت');
  }, 60_000);
});

describe('responsive overflow uses real sideways scrolling', () => {
  it('ignores wide content the site clips (overflow-x: hidden, off-canvas menus)', async () => {
    const s = new BrowserSession();
    await s.open();
    try {
      const ctx = await s.newContext({ allowPrivate: true });
      const page = await ctx.newPage();
      await page.setContent('<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;overflow-x:hidden"><div style="position:absolute;left:100%;width:400px">drawer</div><p>ok</p></body></html>');
      const clipped = await checkResponsive(page);
      expect(clipped.candidates).toEqual([]);
      expect(clipped.screens.every((x) => x.ok)).toBe(true);
      // 900px content on a page laid out at the device width: every phone and portrait tablet scrolls; landscape and desktop are fine
      await page.setContent('<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0"><div style="width:900px">too wide</div></body></html>');
      const wide = await checkResponsive(page);
      expect(wide.screens).toHaveLength(11);
      expect(wide.candidates.map((c) => c.title)).toEqual(['Page scrolls sideways on phones', 'Page scrolls sideways on tablets']);
      expect(wide.candidates[0]!.detail).toContain('Small phone 320×640: page is 900px wide');
      expect(wide.screens.filter((x) => !x.ok).map((x) => x.width)).toEqual([320, 360, 375, 390, 430, 844, 768]);
      await ctx.close();
    } finally {
      await s.close();
    }
  }, 60_000);
});

// Safari's engine (WebKit) needs system libraries that CI installs (`--with-deps`); on a machine
// without them the WebKit case is skipped locally — but CI must run both.
describe('other engines: Safari (WebKit) and Firefox', () => {
  const engines = ['firefox', 'webkit'] as const;
  const usable = new Map<string, boolean>();
  beforeAll(async () => {
    for (const e of engines) {
      const s = new BrowserSession(e);
      usable.set(
        e,
        await s.open().then(
          () => s.close().then(() => true),
          () => false,
        ),
      );
    }
  }, 60_000);

  it('CI can start every engine', () => {
    if (process.env['CI']) expect(Object.fromEntries(usable)).toEqual({ firefox: true, webkit: true });
  });

  for (const engine of engines) {
    it(`${engine}: a light pass at one screen size, as that browser`, async (t) => {
      if (!usable.get(engine)) return t.skip();
      const s = new BrowserSession(engine);
      await s.open();
      try {
        expect(s.version()).toMatch(engine === 'webkit' ? /^WebKit \d/ : /^Firefox \d/);
        const page = 'data:text/html,<meta name=viewport content="width=device-width, initial-scale=1"><p>hello</p><div style="width:900px">wide</div><script>document.title = navigator.userAgent</script>';
        const view = engine === 'webkit' ? { name: 'mobile', width: 390, height: 844 } : { name: 'desktop', width: 1280, height: 800 };
        const screen = { ...view, group: engine === 'webkit' ? 'phone' : 'desktop', label: 'x' } as const;
        const r = await scanPageInBrowser(s, page, { allowPrivate: true, light: true, screens: [screen], shotSizes: [view], viewport: view, mobile: engine === 'webkit' });
        expect(r.error).toBeUndefined();
        expect(r.screens).toHaveLength(1);
        expect(r.shots.map((x) => x.viewport)).toEqual([view.name]);
        expect(r.html).toContain(engine === 'webkit' ? 'iPhone' : 'Firefox');
        if (engine === 'webkit') expect(r.candidates.some((c) => c.ruleId === 'responsive-overflow')).toBe(true);
      } finally {
        await s.close();
      }
    }, 120_000);
  }
});

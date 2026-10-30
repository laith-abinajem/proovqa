import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkConditions } from './conditions.js';
import { BrowserSession } from './session.js';

let server: Server;
let base = '';
const session = new BrowserSession();
const page = (head: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><meta name="viewport" content="width=device-width, initial-scale=1">${head}</head><body>${body}</body></html>`;
// A blocking 1.5 MB script before the main heading: about 8 s on 4G.
const BIG = `/*${'x'.repeat(1_500_000)}*/`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html' }).end(s);
    switch (req.url) {
      case '/dark':
        // Fine in light mode; in dark mode the note keeps a dark colour on a dark background.
        return html(
          page(
            '<style>body{background:#fff;color:#111;font:16px sans-serif} @media (prefers-color-scheme: dark){body{background:#111;color:#eee}.note{color:#333}}</style>',
            '<h1>Shop</h1><p class="note">Free delivery over 50 JOD</p>',
          ),
        );
      case '/motion':
        return html(page('<style>@keyframes spin{to{transform:rotate(360deg)}} .spinner{width:40px;height:40px;background:#08c;animation:spin 2s linear infinite}</style>', '<h1>Loading</h1><div class="spinner"></div>'));
      case '/heavy':
        return html(page('<script src="/big.js"></script>', '<h1 style="font-size:48px">Welcome to the shop, everything is on sale today</h1>'));
      case '/big.js':
        return res.writeHead(200, { 'content-type': 'text/javascript' }).end(BIG);
      case '/basket':
        // Reads its own formatted price back (NaN once digits are Arabic-Indic), keeps settings
        // only for English, and shows a date in the Hijri calendar to ar-SA visitors (asked for here:
        // Chromium 130 did that by default for ar-SA, Chromium 151 shows Gregorian).
        return html(
          page(
            '',
            `<h1>Basket</h1><p>Total: <span id="total"></span></p><p>Ordered <time id="on"></time></p><p id="ship"></p>
            <script>const shown = (1234.5).toLocaleString(); document.getElementById('total').textContent = parseFloat(shown.replace(',', '')).toFixed(2) + ' SAR';
            document.getElementById('on').textContent = new Date(Date.UTC(2026, 9, 30, 9)).toLocaleDateString(undefined, navigator.language === 'ar-SA' ? { calendar: 'islamic-umalqura' } : {});
            const ship = { en: { days: 3 } }[navigator.language.split('-')[0]]; document.getElementById('ship').textContent = 'Arrives in ' + ship.days + ' days';</script>`,
          ),
        );
      case '/welcome':
        // Sends Arabic browsers to an Arabic page that does not exist.
        if (String(req.headers['accept-language'] ?? '').startsWith('ar')) return res.writeHead(302, { location: '/ar/welcome' }).end();
        return html(page('', '<h1>Welcome</h1>'));
      case '/ar/welcome':
        return res.writeHead(404).end('not found');
      default:
        return html(page('<style>body{background:#fff;color:#111}</style>', '<h1>Plain page</h1><p>Nothing special.</p>'));
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => server.close(() => r()));
});

// The 4G timing is a lab measurement: on a busy machine one run can be slow and the next fast,
// which the rulebook makes a doubt to review (03 § oracles, Explainability), never a finding. The
// tests of other rules leave that doubt out; a slow page measured twice still fails them.
type Result = Awaited<ReturnType<typeof checkConditions>>;
const steady = (r: Result) => r.candidates.filter((c) => !(c.ruleId === 'perf-lcp-slow-4g' && c.needsReview));

describe('checkConditions', () => {
  it('a plain page: no dark mode, nothing moving, fast on 4G — no findings', async () => {
    const r = await checkConditions(session, `${base}/plain`, { allowPrivate: true });
    expect({ ...r, candidates: steady(r) }).toMatchObject({ candidates: [], darkMode: false, saudi: { lang: 'en', sameAsEnglish: true }, checkErrors: [] });
    expect(r.slowLcp).toBeLessThan(4000);
  }, 120_000);

  it('low contrast only in dark mode', async () => {
    const r = await checkConditions(session, `${base}/dark`, { allowPrivate: true });
    expect(r.darkMode).toBe(true);
    const [dark, ...rest] = steady(r);
    expect(rest).toEqual([]);
    // axe names the element by its shortest unique selector: the page's only paragraph.
    expect(dark).toMatchObject({ ruleId: 'a11y-color-contrast-dark', locator: 'p', severity: 'S3' });
    expect(dark!.detail).toMatch(/^1 element\(s\) pass WCAG contrast in light mode/);
    expect(dark!.shot?.length).toBeGreaterThan(100);
  }, 120_000);

  it('an animation that ignores "reduce motion"', async () => {
    const r = await checkConditions(session, `${base}/motion`, { allowPrivate: true });
    expect(steady(r)).toEqual([expect.objectContaining({ ruleId: 'a11y-motion-ignores-reduce', observation: true, locator: 'div.spinner' })]);
  }, 120_000);

  it('main content late on a phone on 4G, measured twice', async () => {
    const r = await checkConditions(session, `${base}/heavy`, { allowPrivate: true });
    // A step that failed is set aside in checkErrors; shown first, so a failure says why.
    expect(r.checkErrors).toEqual([]);
    expect(r.slowLcp).toBeGreaterThan(4000);
    const slow = r.candidates.find((c) => c.ruleId === 'perf-lcp-slow-4g');
    expect(slow).toMatchObject({ reproductions: 2, viewport: 'mobile', category: 'performance' });
    expect(slow!.needsReview).toBeUndefined();
  }, 180_000);

  it('a page that breaks only with Saudi settings: NaN price, a script error, Hijri dates', async () => {
    const r = await checkConditions(session, `${base}/basket`, { allowPrivate: true });
    const nan = r.candidates.find((c) => c.ruleId === 'i18n-broken-text-locale');
    expect(nan).toMatchObject({ title: 'Shows "NaN" to visitors with Saudi Arabic settings', locator: 'span#total', severity: 'S2', reproductions: 2, category: 'rtl-i18n' });
    expect(nan!.detail).toMatch(/^"NaN" appears 1 time\(s\) for a visitor with Arabic \(Saudi Arabia\)/);
    expect(nan!.shot?.length).toBeGreaterThan(100);
    expect(r.candidates.find((c) => c.ruleId === 'i18n-script-error-locale')).toMatchObject({ severity: 'S3', reproductions: 2, detail: expect.stringContaining("reading 'days'") });
    expect(r.candidates.find((c) => c.ruleId === 'i18n-hijri-dates-locale')).toMatchObject({ observation: true, severity: 'S4', detail: expect.stringMatching(/^1 date\(s\) show in the Hijri calendar/) });
    expect(steady(r).map((c) => c.ruleId).sort()).toEqual(['i18n-broken-text-locale', 'i18n-hijri-dates-locale', 'i18n-script-error-locale']);
  }, 120_000);

  it('a page that does not open for Arabic browsers (a language redirect to a missing page), checked twice', async () => {
    const r = await checkConditions(session, `${base}/welcome`, { allowPrivate: true });
    expect(r.candidates.filter((c) => c.ruleId.startsWith('i18n-'))).toEqual([
      expect.objectContaining({ ruleId: 'i18n-page-fails-locale', reproductions: 2, severity: 'S2', detail: expect.stringContaining('the page answered 404') }),
    ]);
    expect(r.saudi).toBeNull();
  }, 120_000);
});

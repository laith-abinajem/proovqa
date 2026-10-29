import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkPrivacy } from './privacy.js';
import { BrowserSession, type ContextOptions } from './session.js';

let server: Server;
let base = '';
const session = new BrowserSession();
const page = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body>${body}</body></html>`;
const footer = '<footer><a href="/privacy">Privacy policy</a></footer>';
const notice = '<div class="cc">We use cookies to improve your visit. <button>Accept all</button></div>';

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html' }).end(page(s));
    switch (req.url) {
      case '/banner-tracking':
        // A consent platform on the page, yet analytics and its cookie run before any answer.
        return html(`<script src="https://cdn.cookielaw.org/scripttemplates/otSDKStub.js"></script><h1>Shop</h1>${footer}
          <script>document.cookie = '_ga=GA1.1.123.456; path=/'; fetch('https://www.google-analytics.com/g/collect?v=2&tid=G-TEST');</script>`);
      case '/consent-mode':
        // Analytics in Google consent mode with storage denied: waiting, not tracking.
        return html(`<h1>Shop</h1>${notice}${footer}<script>fetch('https://region1.google-analytics.com/g/collect?v=2&tid=G-TEST&gcs=G100');</script>`);
      case '/no-banner':
        return html(`<h1>Shop</h1><script>fetch('https://www.facebook.com/tr?id=1&ev=PageView');</script>`);
      default:
        return html(`<h1>Clean</h1>${footer}`);
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
  // Tracker and consent-platform addresses are answered here: nothing reaches Google or Meta.
  const open = session.newContext.bind(session);
  session.newContext = async (o?: ContextOptions) => {
    const ctx = await open(o);
    await ctx.route(/google-analytics\.com|facebook\.com|cookielaw\.org/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    return ctx;
  };
}, 60_000);

afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => server.close(() => r()));
});

const check = (path: string) => checkPrivacy(session, `${base}${path}`, { allowPrivate: true });

describe('checkPrivacy', () => {
  it('a cookie banner, while analytics and its cookie already run: the site contradicts itself', async () => {
    const r = await check('/banner-tracking');
    expect(r).toMatchObject({ trackers: ['Google Analytics'], cookies: ['_ga'], banner: 'OneTrust', privacyLink: true });
    expect(r.candidates).toEqual([expect.objectContaining({ ruleId: 'privacy-tracking-before-consent', oracle: 'claims', category: 'privacy' })]);
  }, 60_000);

  it('Google consent mode with storage denied counts as waiting', async () => {
    const r = await check('/consent-mode');
    expect(r).toMatchObject({ trackers: [], cookies: [], banner: 'cookie notice', candidates: [] });
  }, 60_000);

  it('tracking with no banner is for review; no privacy-policy link is reported', async () => {
    const r = await check('/no-banner');
    expect(r).toMatchObject({ trackers: ['Meta Pixel'], banner: null, privacyLink: false });
    expect(r.candidates.map((c) => [c.ruleId, c.needsReview ?? false, c.severity])).toEqual([
      ['privacy-tracking-without-consent', true, 'S4'],
      ['privacy-policy-link-missing', false, 'S3'],
    ]);
  }, 60_000);

  it('a clean page: nothing to report', async () => {
    expect((await check('/clean')).candidates).toEqual([]);
  }, 60_000);
});

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { advisoriesFor, compareVersions, detectLibraries, librariesFromUrls, vulnerableLibraryCandidates } from './libraries.js';
import { BrowserSession } from './session.js';

describe('versions and advisories', () => {
  it('orders versions, with a pre-release before its release', () => {
    expect(compareVersions('3.10.0', '3.9.9')).toBeGreaterThan(0);
    expect(compareVersions('1.12.4', '1.12.4')).toBe(0);
    expect(compareVersions('1.9.0b1', '1.9.0')).toBeLessThan(0);
    expect(compareVersions('3.0.0-rc1', '3.0.0')).toBeLessThan(0);
    expect(compareVersions('3.0.0', '3.0.0.1')).toBeLessThan(0);
  });

  it('reads versions from CDN addresses and file names — not from query strings', () => {
    const seen = librariesFromUrls([
      'https://ajax.googleapis.com/ajax/libs/jquery/3.4.1/jquery.min.js',
      'https://shop.example/js/jquery-1.12.4.min.js?v=2',
      'https://cdn.jsdelivr.net/npm/bootstrap@3.3.7/dist/js/bootstrap.min.js',
      'https://shop.example/wp-includes/js/jquery/jquery.min.js?ver=3.7.1',
      'not a url',
    ]);
    expect(seen.map((s) => `${s.id}@${s.version}`)).toEqual(['jquery@3.4.1', 'jquery@1.12.4', 'bootstrap@3.3.7']);
  });

  it('matches the published ranges (jQuery 3.4.1: CVE-2020-11022 and -11023; 3.7.1: none)', () => {
    expect(advisoriesFor('jquery', '3.4.1').flatMap((a) => a.ids).sort()).toEqual(['CVE-2020-11022', 'CVE-2020-11023']);
    expect(advisoriesFor('jquery', '3.7.1')).toEqual([]);
    expect(advisoriesFor('no-such-library', '1.0.0')).toEqual([]);
  });

  it('one finding per library version, its severity from the worst advisory, and an end-of-life line said plainly', () => {
    const c = vulnerableLibraryCandidates([
      { id: 'jquery', name: 'jQuery', version: '3.4.1', from: 'runtime' },
      { id: 'jquery', name: 'jQuery', version: '3.4.1', from: 'https://cdn.example/jquery/3.4.1/jquery.min.js' },
      { id: 'jquery', name: 'jQuery', version: '2.2.4', from: 'https://cdn.example/jquery/2.2.4/jquery.min.js' },
      { id: 'jquery', name: 'jQuery', version: '3.7.1', from: 'runtime' },
    ]);
    expect(c.map((x) => x.title)).toEqual(['jQuery 3.4.1 has published security flaws', 'jQuery 2.2.4 has published security flaws']);
    expect(c[0]).toMatchObject({ ruleId: 'sec-vulnerable-library', category: 'security', severity: 'S3', oracle: 'world', locator: 'page' });
    expect(c[0]!.detail).toMatch(/^The page runs jQuery 3\.4\.1 \(read from the library itself\), which 2 published advisories cover — fixed in 3\.5\.0 or later\. CVE-2020-1102[23] \(medium\)/);
    expect(c[1]!.locator).toBe('https://cdn.example/jquery/2.2.4/jquery.min.js');
    expect(c[1]!.detail).toContain('the latest fixes are in 3.5.0, and this line is end of life, so move to a supported version');
  });
});

let server: Server;
let base = '';
const session = new BrowserSession();

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url?.endsWith('.js')) return res.writeHead(200, { 'content-type': 'text/javascript' }).end('/* library */');
    // jQuery and Underscore report their versions; a look-alike `_` that is neither; a getter
    // that throws; Moment.js only from its CDN address.
    res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title>
      <script src="/ajax/libs/moment.js/2.29.1/moment.min.js"></script>
      <script>window.jQuery = function () {}; window.jQuery.fn = { jquery: '3.4.1' }; window.jQuery.migrateVersion = '3.4.1';
      window._ = { VERSION: '1.13.8', debounce() {} };
      Object.defineProperty(window, 'Vue', { get() { throw new Error('no peeking'); } });</script></head><body><h1>Shop</h1></body></html>`);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('detectLibraries (in a browser)', () => {
  it('reads versions from the libraries themselves and from script addresses, and survives hostile getters', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const page = await ctx.newPage();
      await page.goto(`${base}/`);
      const seen = await detectLibraries(page);
      expect(seen).toEqual([
        { id: 'jquery', name: 'jQuery', version: '3.4.1', from: 'runtime' },
        { id: 'jquery-migrate', name: 'jQuery Migrate', version: '3.4.1', from: 'runtime' },
        { id: 'underscore.js', name: 'Underscore', version: '1.13.8', from: 'runtime' },
        { id: 'moment.js', name: 'Moment.js', version: '2.29.1', from: `${base}/ajax/libs/moment.js/2.29.1/moment.min.js` },
      ]);
      const titles = vulnerableLibraryCandidates(seen).map((c) => c.title);
      expect(titles).toContain('jQuery 3.4.1 has published security flaws');
      expect(titles).toContain('Moment.js 2.29.1 has published security flaws');
      expect(titles.some((t) => t.startsWith('Underscore'))).toBe(false);
    } finally {
      await ctx.close();
    }
  }, 60_000);
});

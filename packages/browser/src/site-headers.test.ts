// Needs Chromium: the site's own secrets go with its requests, and never with a hop a redirect takes elsewhere.
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserSession } from './session.js';

const session = new BrowserSession();
const seen: { at: string; secret: string | undefined }[] = [];
let site: Server;
let other: Server;
let siteBase = '';
let otherBase = '';
const listen = async (s: Server) => {
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return (s.address() as AddressInfo).port;
};
const note = (where: string, h: IncomingHttpHeaders) => seen.push({ at: where, secret: h['x-proov-bypass'] as string | undefined });

beforeAll(async () => {
  site = createServer((req, res) => {
    note(`site${req.url}`, req.headers);
    if (req.url === '/go') return res.writeHead(302, { location: `${otherBase}/land` }).end();
    if (req.url === '/hop') return res.writeHead(302, { location: '/home' }).end();
    res.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Site</h1>');
  });
  other = createServer((req, res) => {
    note(`other${req.url}`, req.headers);
    res.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Elsewhere</h1>');
  });
  siteBase = `http://127.0.0.1:${await listen(site)}`;
  // The same machine by another name: another host, so another site.
  otherBase = `http://localhost:${await listen(other)}`;
  await session.open();
}, 60_000);
afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => site.close(() => r()));
  await new Promise<void>((r) => other.close(() => r()));
});

describe("the site's secrets in the browser", () => {
  it('go with each request on the site, and not with the hop a redirect takes to another site', async () => {
    const ctx = await session.newContext({ allowPrivate: true, siteHeaders: { site: `${siteBase}/`, headers: { 'x-proov-bypass': 'S3CRET' } } });
    try {
      const page = await ctx.newPage();
      await page.goto(`${siteBase}/go`);
      expect(await page.textContent('h1')).toBe('Elsewhere');
      expect(seen).toEqual([
        { at: 'site/go', secret: 'S3CRET' },
        { at: 'other/land', secret: undefined },
      ]);
      // A redirect within the site: checked hop by hop first, then taken by the browser, every hop with the secret.
      seen.length = 0;
      await page.goto(`${siteBase}/hop`);
      expect(page.url()).toBe(`${siteBase}/home`);
      expect(seen.map((s) => s.at)).toContain('site/home');
      expect(seen.every((s) => s.secret === 'S3CRET')).toBe(true);
    } finally {
      await ctx.close();
    }
  }, 60_000);
});

import { ENGINE_USER_AGENT } from '@proov/browser';
import { loadConfig } from '@proov/config';
import { PLANS } from '@proov/core';
import { headersDetector } from '@proov/detectors';
import { afterAll, describe, expect, it } from 'vitest';
import { buildSite, fill } from './site.js';

const site = buildSite({ appUrl: 'https://app.proov.test/', siteUrl: 'https://proov.test' });
afterAll(() => site.close());

describe("Proov's website", () => {
  it("serves the home page with the dashboard's address in every link into it", async () => {
    const r = await site.inject('/');
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('text/html');
    expect(r.body).not.toContain('{{');
    expect(r.body).toContain('action="https://app.proov.test/#/signup"');
    expect(r.body).toContain('href="https://app.proov.test/#/signin"');
    expect(r.body).toContain('content="https://proov.test/og.png"');
  });

  it("passes Proov's own header checks on every answer, a missing page included", async () => {
    for (const url of ['/', '/bot', '/robots.txt', '/sitemap.xml', '/favicon.svg', '/og.png', '/no-such-page']) {
      const r = await site.inject(url);
      expect(headersDetector('', { url: `https://proov.test${url}`, locale: 'en', headers: r.headers as Record<string, string> }), url).toEqual([]);
    }
  });

  it('answers a page that does not exist with 404, so it never looks found', async () => {
    const r = await site.inject('/pricing-old');
    expect(r.statusCode).toBe(404);
    expect(r.body).toContain('This page does not exist');
  });

  it('sends a page again only when the browser does not already have it', async () => {
    const first = await site.inject('/');
    const etag = String(first.headers.etag);
    expect((await site.inject({ url: '/', headers: { 'if-none-match': etag } })).statusCode).toBe(304);
    expect((await site.inject({ url: '/', headers: { 'if-none-match': '"old"' } })).body).toBe(first.body);
  });

  it('serves its share image as an image', async () => {
    const r = await site.inject('/og.png');
    expect(r.headers['content-type']).toBe('image/png');
    expect(r.rawPayload.subarray(1, 4).toString()).toBe('PNG');
  });

  it('lists its pages for search engines at its own address', async () => {
    expect((await site.inject('/robots.txt')).body).toContain('Sitemap: https://proov.test/sitemap.xml');
    const map = (await site.inject('/sitemap.xml')).body;
    expect(map).toContain('<loc>https://proov.test/</loc>');
    expect(map).toContain('<loc>https://proov.test/bot</loc>');
  });

  it("shows every user agent ProovBot really sends on ProovBot's page", async () => {
    const page = (await site.inject('/bot')).body;
    for (const ua of [loadConfig({}).SCANNER_USER_AGENT, ...Object.values(ENGINE_USER_AGENT)]) expect(page).toContain(ua);
  });

  it('shows the Free plan as the code enforces it', async () => {
    const body = (await site.inject('/')).body;
    expect(body).toContain(`${PLANS.free.scansPerMonth} scans a month`);
    expect(body).toContain(`Up to ${PLANS.free.pagesPerScan} pages in each scan`);
  });

  it('refuses a page with a placeholder it has no value for', () => {
    expect(() => fill('{{NOPE}}', { appUrl: 'https://a.test', siteUrl: 'https://s.test' })).toThrow('{{NOPE}}');
  });

  it('writes an address into a page so it cannot leave its attribute', () => {
    expect(fill('<a href="{{APP}}/x">', { appUrl: 'https://a.test/?q=1&r="2"', siteUrl: 'https://s.test' })).toBe('<a href="https://a.test/?q=1&amp;r=%222%22/x">');
  });
});

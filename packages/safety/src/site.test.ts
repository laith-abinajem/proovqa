import { describe, expect, it } from 'vitest';
import { carriesSiteSecrets, isOnSite, localFileRefusal } from './site.js';

describe('isOnSite', () => {
  it('accepts the site, www and subdomains', () => {
    expect(isOnSite('https://shop.test/a', 'https://www.shop.test')).toBe(true);
    expect(isOnSite('https://www.shop.test/a', 'shop.test')).toBe(true);
    expect(isOnSite('https://cdn.shop.test/x.js', 'https://shop.test')).toBe(true);
  });
  it('refuses other sites, including look-alikes', () => {
    expect(isOnSite('https://shop.test.evil.test/', 'https://shop.test')).toBe(false);
    expect(isOnSite('https://evilshop.test/', 'https://shop.test')).toBe(false);
    expect(isOnSite('https://www.google-analytics.com/collect', 'https://shop.test')).toBe(false);
    expect(isOnSite('not a url', 'https://shop.test')).toBe(false);
  });
});

describe('a local file as a scan target', () => {
  it('is read only on a machine trusted for local development, and only a web page', () => {
    expect(localFileRefusal('/srv/site/index.html', false)).toMatch(/starting with https/);
    expect(localFileRefusal('/srv/site/index.html', true)).toBeNull();
    expect(localFileRefusal('build/about.HTM', true)).toBeNull();
    for (const t of ['/proc/self/environ', '.env', '/home/me/.ssh/id_rsa', '/srv/site/index.html.bak']) expect(localFileRefusal(t, true), t).toMatch(/\.html or \.htm/);
    expect(localFileRefusal('file:///etc/passwd', true)).toMatch(/only http\(s\) addresses or local files/);
  });
});

describe("the site's own secrets", () => {
  it('go only to the site, and only over the scheme of its saved address', () => {
    expect(carriesSiteSecrets('https://shop.test/a', 'https://shop.test/')).toBe(true);
    expect(carriesSiteSecrets('https://cdn.shop.test/a', 'https://shop.test/')).toBe(true);
    expect(carriesSiteSecrets('http://shop.test/a', 'https://shop.test/')).toBe(false);
    expect(carriesSiteSecrets('https://other.test/a', 'https://shop.test/')).toBe(false);
    expect(carriesSiteSecrets('http://127.0.0.1:5173/a', 'http://127.0.0.1:5173/')).toBe(true);
  });
});


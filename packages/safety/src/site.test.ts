import { describe, expect, it } from 'vitest';
import { isOnSite } from './site.js';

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

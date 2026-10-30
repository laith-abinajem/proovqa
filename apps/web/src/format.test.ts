import { describe, expect, it } from 'vitest';
import { ago, duration, hostOf, plural, shortUrl, siteFor, stepLine, verdictHeadline } from './format.js';

describe('format', () => {
  const now = new Date('2026-10-29T12:00:00Z').getTime();
  it('relative time', () => {
    expect(ago('2026-10-29T11:59:50Z', now)).toBe('just now');
    expect(ago('2026-10-29T11:30:00Z', now)).toBe('30m ago');
    expect(ago('2026-10-29T07:00:00Z', now)).toBe('5h ago');
    expect(ago('2026-10-27T12:00:00Z', now)).toBe('2d ago');
    expect(ago(null, now)).toBe('');
  });
  it('durations', () => {
    expect(duration('2026-10-29T11:59:20Z', '2026-10-29T12:00:00Z')).toBe('40s');
    expect(duration('2026-10-29T11:57:40Z', '2026-10-29T12:00:00Z')).toBe('2m 20s');
    expect(duration(null, null)).toBe('—');
  });
  it('urls', () => {
    expect(shortUrl('https://www.shop.com/products/a/?x=1')).toBe('shop.com/products/a');
    expect(shortUrl('https://shop.com/')).toBe('shop.com');
    expect(hostOf('https://www.shop.com/a')).toBe('shop.com');
    expect(shortUrl('not a url')).toBe('not a url');
  });
  it('plural', () => {
    expect(plural(1, 'page')).toBe('1 page');
    expect(plural(3, 'page')).toBe('3 pages');
  });
});

describe('verdictHeadline', () => {
  const base = { openBySeverity: {}, failedBlocking: 0, notTestableBlocking: 0, pagesTested: 38, pagesTotal: 40 };
  it('says what blocks, what to fix, or that it is ready', () => {
    expect(verdictHeadline({ ...base, verdict: 'not-ready', openBySeverity: { S1: 1 }, failedBlocking: 1 })).toBe('2 problems block going live · 38 of 40 pages tested');
    expect(verdictHeadline({ ...base, verdict: 'ready-with-risks', openBySeverity: { S2: 1 }, notTestableBlocking: 2 })).toBe('1 critical bug to fix · 2 key checks not tested yet · 38 of 40 pages tested');
    expect(verdictHeadline({ ...base, verdict: 'ready', pagesTotal: 38 })).toBe('Ready to go live · 38 pages tested');
  });
  it('finds the saved site of a typed address', () => {
    const sites = [{ origin: 'https://www.shop.test' }, { origin: 'file:///tmp/x.html' }, { origin: null }];
    expect(siteFor('https://shop.test/products', sites)).toBe(sites[0]);
    expect(siteFor('http://www.shop.test', sites)).toBe(sites[0]);
    expect(siteFor('https://other.test', sites)).toBeNull();
    expect(siteFor('shop.test', sites)).toBeNull();
  });
});

describe('stepLine', () => {
  it('leaves English as it is', () => {
    expect(stepLine('Open https://s.test/a at mobile width')).toBe('Open https://s.test/a at mobile width');
  });
});

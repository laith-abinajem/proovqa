import { describe, expect, it } from 'vitest';
import { ago, duration, hostOf, isolateRuns, plural, shortUrl, siteFor, stepLine, verdictHeadline } from './format.js';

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

describe('isolateRuns', () => {
  const I = (s: string) => `\u2068${s}\u2069`;
  it('keeps code, addresses and quoted text in their own order inside Arabic', () => {
    expect(isolateRuns('فتقرؤها parseFloat() على أنها NaN، وتُكتب')).toBe(`فتقرؤها ${I('parseFloat()')} على أنها ${I('NaN')}، وتُكتب`);
    expect(isolateRuns('أول ظهور في span#total. أحد السكربتات')).toBe(`أول ظهور في ${I('span#total')}. أحد السكربتات`);
    expect(isolateRuns('إجابة خطأ (HTTP 500) تحتوي')).toBe(`إجابة خطأ ${I('(HTTP 500)')} تحتوي`);
    expect(isolateRuns('يظهر "NaN" مرة')).toBe(`يظهر ${I('"NaN"')} مرة`);
  });
  it('leaves a bracket whose partner is in the Arabic outside the isolate', () => {
    expect(isolateRuns('jQuery 2.2.4 (من https://cdn.example/jquery.min.js)، وتشمل')).toBe(`${I('jQuery 2.2.4')} (من ${I('https://cdn.example/jquery.min.js')})، وتشمل`);
    expect(isolateRuns('من JSON (الحقول: id, email, phone). القيم')).toBe(`من ${I('JSON')} (الحقول: ${I('id, email, phone')}). القيم`);
    expect(isolateRuns('CVE-2020-11023 (متوسطة): passing HTML · CVE-2020-11022 (متوسطة): Regex')).toBe(
      `${I('CVE-2020-11023')} (متوسطة): ${I('passing HTML · CVE-2020-11022')} (متوسطة): ${I('Regex')}`,
    );
  });
  it('isolates each line on its own, and leaves Arabic-only text and text without Latin as it is', () => {
    expect(isolateRuns('الصفحات التي فيها الرابط:\nhttps://s.test/a\nhttps://s.test/b')).toBe(`الصفحات التي فيها الرابط:\n${I('https://s.test/a')}\n${I('https://s.test/b')}`);
    expect(isolateRuns('لا يوجد عنوان في الصفحة')).toBe('لا يوجد عنوان في الصفحة');
    expect(isolateRuns('(١٬٢٣٤٫٥) — نص')).toBe('(١٬٢٣٤٫٥) — نص');
  });
});

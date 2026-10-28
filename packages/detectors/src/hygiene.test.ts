import { describe, expect, it } from 'vitest';
import { compromiseDetector, formsDetector, hygieneDetector } from './index.js';

const ctx = { url: 'https://shop.example.com/', locale: 'en' };

describe('hygieneDetector', () => {
  it('flags noindex left on production as S2', () => {
    const c = hygieneDetector('<html><head><meta name="robots" content="noindex,nofollow"></head></html>', ctx);
    expect(c.find((x) => x.ruleId === 'golive-noindex')?.severity).toBe('S2');
  });
  it('flags a missing viewport meta and missing OG tags', () => {
    const ids = hygieneDetector('<html><head><title>x</title></head><body>hi</body></html>', ctx).map((c) => c.ruleId);
    expect(ids).toContain('responsive-no-viewport-meta');
    expect(ids).toContain('seo-og-missing');
  });
  it('is quiet on a well-formed head', () => {
    const html =
      '<html><head><meta name="viewport" content="width=device-width"><meta property="og:title" content="X"><meta property="og:image" content="/x.png"></head><body>Welcome</body></html>';
    expect(hygieneDetector(html, ctx)).toEqual([]);
  });
});

describe('compromiseDetector', () => {
  it('flags a cryptominer script as S1', () => {
    const c = compromiseDetector('<script src="https://coinhive.com/lib/coinhive.min.js"></script>', ctx);
    expect(c[0]?.severity).toBe('S1');
  });
  it('flags hidden spam links', () => {
    const c = compromiseDetector('<div style="display:none"><a href="https://x.biz/cheap-viagra">cheap viagra</a></div>', ctx);
    expect(c[0]?.ruleId).toBe('compromise-hidden-spam-links');
  });
  it('ignores visible normal links', () => {
    expect(compromiseDetector('<a href="/about">About us</a>', ctx)).toEqual([]);
  });
});

describe('formsDetector extras', () => {
  it('flags an https page form posting to http', () => {
    const c = formsDetector('<form action="http://x.com/s"><input name="q" aria-label="q"><button>Go</button></form>', ctx);
    expect(c.map((x) => x.ruleId)).toContain('sec-insecure-form-action');
  });
  it('flags a form without a submit control', () => {
    const c = formsDetector('<form><input name="q" aria-label="q"><button type="button">Go</button></form>', ctx);
    expect(c.map((x) => x.ruleId)).toContain('form-no-submit');
  });
  it('flags an email field typed as text', () => {
    const c = formsDetector('<form><label>E <input name="email" type="text"></label><button>Send</button></form>', ctx);
    expect(c.map((x) => x.ruleId)).toContain('input-email-not-typed');
  });
});

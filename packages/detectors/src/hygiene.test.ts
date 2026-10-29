import { describe, expect, it } from 'vitest';
import { compromiseDetector, formsDetector, hygieneDetector } from './index.js';

const ctx = { url: 'https://shop.example.com/', locale: 'en' };

describe('hygieneDetector', () => {
  it('flags noindex left on production as S2', () => {
    const c = hygieneDetector('<html><head><meta name="robots" content="noindex,nofollow"></head></html>', ctx);
    expect(c.find((x) => x.ruleId === 'golive-noindex')?.severity).toBe('S2');
  });
  it('does not flag noindex on sign-up, login, checkout or thank-you pages (intended)', () => {
    const html = '<html><head><meta name="robots" content="noindex,follow"></head></html>';
    for (const url of ['https://shop.example.com/pricing/start?plan=growth', 'https://shop.example.com/login', 'https://shop.example.com/checkout/step-2', 'https://shop.example.com/thank-you']) {
      expect(hygieneDetector(html, { url, locale: 'en' }).filter((x) => /noindex/.test(x.ruleId))).toEqual([]);
    }
  });
  it('asks to confirm noindex on an ordinary content page, without blocking go-live', () => {
    const c = hygieneDetector('<html><head><meta name="robots" content="noindex"></head></html>', { url: 'https://shop.example.com/about', locale: 'en' });
    expect(c.find((x) => x.ruleId === 'seo-noindex-page')?.severity).toBe('S3');
    expect(c.some((x) => x.ruleId === 'golive-noindex')).toBe(false);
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
  it('a one-field search form without a submit button is fine (Enter submits it)', () => {
    const c = formsDetector('<form action="/search"><input name="q" type="text" aria-label="Search"></form>', ctx);
    expect(c.map((x) => x.ruleId)).not.toContain('form-no-submit');
  });
  it('a form with two text fields and no submit button goes to needs review', () => {
    const c = formsDetector('<form id="f"><input name="a" aria-label="a"><input name="b" aria-label="b"><button type="button">Go</button></form>', ctx);
    expect(c.find((x) => x.ruleId === 'form-no-submit')).toMatchObject({ needsReview: true, locator: 'form#f' });
  });
  it('accepts every real way of labelling a field', () => {
    const html =
      '<label for="s">Search</label><input id="s" name="q"><input name="a" aria-labelledby="x"><input name="b" title="Phone"><label>Name <input name="n"></label><input name="c" aria-label="City">';
    expect(formsDetector(html, ctx).filter((x) => x.ruleId.startsWith('input-') && /label/.test(x.ruleId))).toEqual([]);
  });
  it('a placeholder-only field is a note, an unlabelled field is a bug', () => {
    const c = formsDetector('<input name="q" type="text" placeholder="Search"><input name="zip2" type="text">', ctx);
    expect(c.find((x) => x.ruleId === 'input-placeholder-only-label')).toMatchObject({ observation: true, severity: 'S4' });
    expect(c.find((x) => x.ruleId === 'input-no-label')?.title).toContain('zip2');
  });
  it('flags an email field typed as text', () => {
    const c = formsDetector('<form><label>E <input name="email" type="text"></label><button>Send</button></form>', ctx);
    expect(c.map((x) => x.ruleId)).toContain('input-email-not-typed');
  });
});

import { describe, expect, it } from 'vitest';
import { seoDetector } from './seo.js';

const page = (body: string, head = '') => `<!doctype html><html><head><title>t</title><meta name="description" content="d">${head}</head><body><h1>Shop</h1>${body}</body></html>`;
const ld = (o: unknown) => `<script type="application/ld+json">${typeof o === 'string' ? o : JSON.stringify(o)}</script>`;
const rules = (html: string) => seoDetector(html, { url: 'https://s.test/', locale: 'en' }).map((c) => c.ruleId);
const product = (price: unknown) => ({ '@context': 'https://schema.org', '@type': 'Product', name: 'Mug', offers: { '@type': 'Offer', price, priceCurrency: 'SAR' } });

describe('structured data', () => {
  it('JSON-LD that does not parse is reported', () => {
    expect(rules(page('', ld('{"@type": "Product", name: oops}')))).toContain('seo-structured-data-invalid');
    expect(rules(page('', ld(product(10))))).not.toContain('seo-structured-data-invalid');
  });

  it('a structured price the page shows is fine — in any common format, Arabic digits included', () => {
    expect(rules(page('<p>10.00 SAR</p>', ld(product('10.00'))))).not.toContain('seo-structured-price-mismatch');
    expect(rules(page('<p>SAR 1,250</p>', ld(product(1250))))).not.toContain('seo-structured-price-mismatch');
    expect(rules(page('<p>١٢٥٠٫٥٠ ر.س</p>', ld(product(1250.5))))).not.toContain('seo-structured-price-mismatch');
    expect(rules(page('<p>1.250,50 €</p>', ld(product('1250.50'))))).not.toContain('seo-structured-price-mismatch');
  });

  it('a structured price the page never shows is for review (also inside @graph)', () => {
    const graph = { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, product(99)] };
    const found = seoDetector(page('<p>Now 79 SAR</p>', ld(graph)), { url: 'https://s.test/', locale: 'en' }).find((c) => c.ruleId === 'seo-structured-price-mismatch');
    expect(found).toMatchObject({ needsReview: true, severity: 'S3' });
    expect(found!.detail).toContain('99');
    // "990" on the page is not "99".
    expect(rules(page('<p>990 SAR</p>', ld(product(99))))).toContain('seo-structured-price-mismatch');
  });
});

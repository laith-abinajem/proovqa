import { describe, expect, it } from 'vitest';
import { escapeHtml, renderReportHtml, type ReportData } from './index.js';

const data: ReportData = {
  target: 'elegancestore.com',
  scanDate: '2026-10-28',
  verdict: 'not-ready',
  verdictReasons: ['1 open S1 blocker.'],
  findings: [
    {
      severity: 'S1',
      title: 'Checkout fails with mada on iPhone Safari',
      url: 'https://elegancestore.com/checkout',
      oracle: 'purpose',
      category: 'functional',
      fixHint: 'Add a Safari handler to the pay button.',
    },
  ],
  coverage: { pagesTested: 142, pagesTotal: 158, notCovered: ['Blog (16 pages)'] },
};

describe('report renderer', () => {
  it('renders the verdict and a finding', () => {
    const html = renderReportHtml(data, 'en');
    expect(html).toContain('Not ready');
    expect(html).toContain('Checkout fails with mada');
    expect(html).toContain('142 / 158');
  });

  it('renders Arabic with dir=rtl', () => {
    const html = renderReportHtml(data, 'ar');
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('غير جاهز');
  });

  it('escapes HTML in site-derived text (no stored XSS)', () => {
    const malicious: ReportData = {
      ...data,
      findings: [{ ...data.findings[0]!, title: '<script>alert(1)</script>' }],
    };
    const html = renderReportHtml(malicious, 'en');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('escapeHtml handles the dangerous characters', () => {
    expect(escapeHtml(`<a href="x" & 'y'>`)).toBe('&lt;a href=&quot;x&quot; &amp; &#39;y&#39;&gt;');
  });
});

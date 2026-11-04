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
      type: 'bug',
      affectedPages: 3,
      historyStatus: 'new',
      steps: ['Open /checkout', 'Pay with mada'],
      shotSrc: '/artifacts/scans/x/findings/0.jpg',
    },
    { severity: 'S4', title: 'Needs review: contrast', url: 'https://e.com/', oracle: 'standards', category: 'accessibility', fixHint: 'Check by hand', type: 'needs-review' },
  ],
  coverage: { pagesTested: 142, pagesTotal: 158, notCovered: ['Blog (16 pages)'], pagesFull: 10 },
  scores: { Functional: 60, Accessibility: null },
  checklist: [{ key: 'https', label: 'HTTPS', blocking: true, state: 'passed' }],
  pages: [{ url: 'https://e.com/', title: 'Home', status: 'issues', depth: 'full', httpStatus: 200, findings: 2, shots: [{ viewport: 'mobile', src: '/artifacts/scans/x/pages/0-mobile.jpg' }], metrics: { lcp: 2100, cls: 0.02 } }],
  fixed: [{ title: 'Old bug' }],
};

describe('report renderer', () => {
  it('renders the verdict, findings, scores, checklist, pages and history', () => {
    const html = renderReportHtml(data, 'en');
    expect(html).toContain('Not ready');
    expect(html).toContain('Checkout fails with mada');
    expect(html).toContain('142 / 158');
    expect(html).toContain('Seen on 3 pages');
    expect(html).toContain('Needs review');
    expect(html).toContain('/artifacts/scans/x/findings/0.jpg');
    expect(html).toContain('Old bug');
    expect(html).toContain('LCP 2.1s');
  });

  it('renders Arabic with dir=rtl', () => {
    const html = renderReportHtml(data, 'ar');
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('غير جاهز');
  });

  it('owner summary is short and in business language', () => {
    const html = renderReportHtml(data, 'en', { mode: 'owner' });
    expect(html).toContain('Owner summary');
    expect(html).toContain('Why it matters');
    expect(html).not.toContain('Needs review: contrast');
  });

  it('escapes HTML in site-derived text (no stored XSS)', () => {
    const malicious: ReportData = { ...data, findings: [{ ...data.findings[0]!, title: '<script>alert(1)</script>' }] };
    const html = renderReportHtml(malicious, 'en');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('refuses foreign image URLs (only our artifacts or data URIs)', () => {
    const evil: ReportData = { ...data, findings: [{ ...data.findings[0]!, shotSrc: 'https://evil.com/x.png" onerror="alert(1)' }] };
    const html = renderReportHtml(evil, 'en');
    expect(html).not.toContain('evil.com');
  });

  it('shows the to-do list, the counter-argument and failed checks, in the report language and escaped', () => {
    const d: ReportData = {
      ...data,
      todos: [{ key: 'test-account', en: 'Create a test account <now>', ar: 'أنشئ حساباً تجريبياً' }],
      findings: data.findings.map((f) => ({ ...f, whyNotBug: { en: 'Might be intended.', ar: 'قد يكون مقصوداً.' } })),
      pages: [{ url: 'https://x.sa/', title: 'Home', status: 'pass', depth: 'light', httpStatus: 200, findings: 0, shots: [], checkErrors: ['contrast: timed out'] }],
    };
    const en = renderReportHtml(d, 'en');
    expect(en).toContain('What we need from you');
    expect(en).toContain('Create a test account &lt;now&gt;');
    expect(en).toContain('Why this might not be a bug:</b> Might be intended.');
    expect(en).toContain('Checks that could not run: contrast: timed out');
    const ar = renderReportHtml(d, 'ar');
    expect(ar).toContain('ما نحتاجه منك');
    expect(ar).toContain('قد يكون مقصوداً.');
    // the owner summary keeps the to-dos (owners close them) but not the developer details
    const owner = renderReportHtml(d, 'en', { mode: 'owner' });
    expect(owner).toContain('Create a test account');
    expect(owner).not.toContain('Why this might not be a bug');
  });

  it('escapeHtml handles the dangerous characters', () => {
    expect(escapeHtml(`<a href="x" & 'y'>`)).toBe('&lt;a href=&quot;x&quot; &amp; &#39;y&#39;&gt;');
  });

  it('shows the change a scan tested: ticket, each check and how it went, escaped, in both languages', () => {
    const withChange: ReportData = {
      ...data,
      change: {
        ticket: { key: 'WEB-12', title: 'Export <invoices>', url: 'https://acme.atlassian.net/browse/WEB-12' },
        branch: 'feature/WEB-12',
        files: 3,
        pages: ['https://e.com/invoices'],
        notes: [],
        results: [
          { name: 'Export an invoice', verify: 'The page says Exported', startUrl: 'https://e.com/invoices', outcome: 'passed', steps: ['1. Click button "Export PDF"'] },
          { name: 'Apply a code', verify: 'Discount applied', startUrl: 'https://e.com/invoices', outcome: 'failed', steps: [], reason: '"Discount applied" is not shown on the page.', shotSrc: 'javascript:alert(1)' },
        ],
      },
    };
    const html = renderReportHtml(withChange, 'en');
    expect(html).toContain('The change tested');
    expect(html).toContain('<a href="https://acme.atlassian.net/browse/WEB-12" rel="noopener noreferrer">WEB-12</a> — Export &lt;invoices&gt;');
    expect(html).toContain('feature/WEB-12 · 3 files changed');
    expect(html).toContain('>Works<');
    expect(html).toContain('>Does not work<');
    expect(html).toContain('<li>Click button &quot;Export PDF&quot;</li>');
    expect(html).not.toContain('javascript:alert');
    expect(renderReportHtml(withChange, 'ar')).toContain('التغيير المُختبَر');
    expect(renderReportHtml(data, 'en')).not.toContain('The change tested');
  });

  it('shows the main journeys walked, escaped, in both languages; nothing when none ran', () => {
    const withJourneys: ReportData = {
      ...data,
      journeys: {
        notes: ['Some journeys stopped where the site saves something <cart>.'],
        results: [
          { name: 'Money tour <b>', verify: 'The checkout opens', startUrl: 'https://shop.test/', outcome: 'passed', steps: ['1. Click link "Phone case"'], shotSrc: 'javascript:alert(1)' },
          { name: 'Search', verify: 'Results list the case', startUrl: 'https://shop.test/search', outcome: 'failed', steps: [], reason: '"Phone case" is not shown on the page.' },
        ],
      },
    };
    const html = renderReportHtml(withJourneys, 'en');
    expect(html).toContain('Main journeys');
    expect(html).toContain('Money tour &lt;b&gt;');
    expect(html).toContain('<li>Click link &quot;Phone case&quot;</li>');
    expect(html).toContain('&quot;Phone case&quot; is not shown on the page.');
    expect(html).toContain('Some journeys stopped where the site saves something &lt;cart&gt;.');
    expect(html).not.toContain('javascript:alert');
    expect(renderReportHtml(withJourneys, 'ar')).toContain('الرحلات الرئيسية');
    expect(renderReportHtml(data, 'en')).not.toContain('Main journeys');
  });

  it('shows learned recommended checks when present, and nothing when absent, escaped', () => {
    const withRec: ReportData = { ...data, recommendedChecks: [{ title: 'Read a record back after an edit <x>', how: 'Edit, save, reopen, compare', why: 'seen elsewhere', severity: 'S2' }] };
    const html = renderReportHtml(withRec, 'en');
    expect(html).toContain('learned from other scans');
    expect(html).toContain('Read a record back after an edit &lt;x&gt;');
    expect(html).toContain('Edit, save, reopen, compare');
    expect(renderReportHtml(data, 'en')).not.toContain('learned from other scans');
  });
});

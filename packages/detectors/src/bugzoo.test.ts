import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runHtmlDetectors } from './index.js';

// Load the real bug-zoo P1 page from the repo and run the HTML detectors against it.
const html = readFileSync(
  fileURLToPath(new URL('../../../bugzoo/p1-small/index.html', import.meta.url)),
  'utf8',
);

const ctx = {
  url: 'https://elegancestore.example/',
  locale: 'ar',
  // A deliberately insecure header set so the passive-security detector has something to find.
  headers: { 'content-type': 'text/html' },
};

const candidates = runHtmlDetectors(html, ctx);
const ruleIds = new Set(candidates.map((c) => c.ruleId));

describe('detectors vs bug zoo P1 (HTML-detectable planted bugs)', () => {
  // These planted bugs are detectable from HTML alone (the rest need a browser/network:
  // a11y-contrast, responsive-overflow, broken-link, ui-dead-button — covered later).
  it('catches the missing <title>', () => expect(ruleIds.has('seo-title-missing')).toBe(true));
  it('catches the missing dir="rtl" on an Arabic page', () => expect(ruleIds.has('rtl-dir-missing')).toBe(true));
  it('catches the lorem-ipsum placeholder', () => expect(ruleIds.has('content-placeholder')).toBe(true));
  it('catches the un-isolated phone number in Arabic (bidi)', () =>
    expect(ruleIds.has('bidi-unisolated-run')).toBe(true));
  it('catches the phone field with the wrong mobile keyboard', () =>
    expect(ruleIds.has('input-keyboard')).toBe(true));

  it('does NOT flag the clean traps (false-positive guard)', () => {
    // The real 2029 promo date must not be reported as placeholder/garbage.
    const placeholders = candidates.filter((c) => c.ruleId === 'content-placeholder');
    expect(placeholders.every((c) => !(c.detail ?? '').includes('2029'))).toBe(true);
    // The valid email input must not be flagged for the wrong keyboard.
    const keyboard = candidates.filter((c) => c.ruleId === 'input-keyboard');
    expect(keyboard.every((c) => !c.locator.includes('email'))).toBe(true);
  });
});

describe('passive security headers detector', () => {
  it('flags missing CSP and nosniff when headers are weak', () => {
    const ids = new Set(runHtmlDetectors(html, ctx).map((c) => c.ruleId));
    expect(ids.has('sec-csp-missing')).toBe(true);
    expect(ids.has('sec-nosniff-missing')).toBe(true);
  });
  it('is silent when no headers are supplied (observe-only)', () => {
    const noHeaderCtx = { url: ctx.url, locale: ctx.locale };
    const secCandidates = runHtmlDetectors(html, noHeaderCtx).filter((c) => c.category === 'security');
    expect(secCandidates).toEqual([]);
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fixHintArFor, fixHintFor } from './fix-hints.js';

const ARABIC = /[ء-ي]/;

/** The rule ids of the English hint table, read from the source so a new English hint without
 *  an Arabic one fails here. */
function englishHintRules(): string[] {
  const src = readFileSync(new URL('./fix-hints.ts', import.meta.url), 'utf8');
  const start = src.indexOf('const HINTS: Record<string, string> = {');
  const block = src.slice(start, src.indexOf('\n};', start));
  return [...block.matchAll(/^\s*'([a-z0-9-]+)':/gm)].map((m) => m[1]!);
}

describe('fixHintArFor', () => {
  const rules = englishHintRules();

  it('reads the English table', () => {
    expect(rules.length).toBeGreaterThan(40);
    expect(rules).toContain('seo-title-missing');
    expect(rules).toContain('compromise-hidden-spam-links');
  });

  it('has an Arabic hint for every English hint', () => {
    const generic = fixHintArFor('no-such-rule');
    const missing = rules.filter((r) => {
      const ar = fixHintArFor(r);
      return !ar || ar === generic || !ARABIC.test(ar);
    });
    expect(missing).toEqual([]);
    for (const r of rules) expect(fixHintArFor(r)).not.toBe(fixHintFor(r));
  });

  it('keeps technical names in Latin', () => {
    expect(fixHintArFor('rtl-dir-missing')).toContain('dir="rtl"');
    expect(fixHintArFor('sec-hsts-missing')).toContain('Strict-Transport-Security: max-age=31536000; includeSubDomains');
    expect(fixHintArFor('golive-no-sitemap')).toContain('/sitemap.xml');
    expect(fixHintArFor('golive-no-sitemap')).toContain('robots.txt');
  });

  it('falls back like the English: axe review, axe, then the finding detail', () => {
    expect(fixHintArFor('a11y-review-color-contrast')).toBe('تحقّق من ذلك يدوياً — لم يستطع الفحص الآلي الحسم.');
    expect(fixHintArFor('a11y-image-alt')).toBe('أصلحه وفق قاعدة WCAG المرتبطة في تفاصيل الملاحظة.');
    expect(fixHintArFor('no-such-rule')).toBe('راجع تفاصيل الملاحظة.');
    expect(fixHintFor('no-such-rule')).toBe('See the finding detail.');
  });

  it('gives null without a rule id', () => {
    expect(fixHintArFor(undefined)).toBeNull();
    expect(fixHintArFor('')).toBeNull();
  });
});

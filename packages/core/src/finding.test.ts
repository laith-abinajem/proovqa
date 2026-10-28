import { describe, expect, it } from 'vitest';
import { validateFinding, type Finding } from './finding.js';

// A valid S2 bug with a strong oracle and enough reproductions.
function baseBug(overrides: Partial<Finding> = {}): unknown {
  const f: Finding = {
    id: 'f_1',
    fingerprint: 'fp_1',
    type: 'bug',
    title: 'Coupon not subtracted from total on /cart',
    url: 'https://example.com/cart',
    category: 'functional',
    severity: 'S2',
    confidence: 'high',
    oracle: 'product',
    owner: 'site',
    onCriticalFlow: true,
    env: {
      browser: 'chromium',
      browserVersion: '129',
      viewport: '390x844',
      locale: 'ar',
      timezone: 'Asia/Riyadh',
      egressCountry: 'AE',
      timestamp: '2026-10-28T10:00:00.000Z',
    },
    steps: ['Open /cart', 'Apply coupon SAVE10', 'Read the total'],
    expected: 'Total drops by 10% (Product oracle: line shows the discount)',
    actual: 'Total is unchanged',
    reproductions: 2,
    evidence: [{ type: 'video', ref: 'obj/video/1' }],
    fixHint: 'Recalculate the total server-side after applying a coupon.',
    historyStatus: 'new',
    customerStatus: 'open',
    deterministic: false,
  };
  return { ...f, ...overrides };
}

describe('validateFinding', () => {
  it('accepts a well-formed strong-oracle bug', () => {
    expect(validateFinding(baseBug())).toEqual([]);
  });

  it('rejects a bug built on a weak oracle', () => {
    const errors = validateFinding(baseBug({ oracle: 'comparable' }));
    expect(errors.map((e) => e.code)).toContain('weak-oracle-bug');
  });

  it('allows a weak oracle when published as a suggestion', () => {
    expect(validateFinding(baseBug({ type: 'suggestion', oracle: 'users-desires' }))).toEqual([]);
  });

  it('requires 3 reproductions for an S1 bug', () => {
    const errors = validateFinding(baseBug({ severity: 'S1', reproductions: 2 }));
    expect(errors.map((e) => e.code)).toContain('insufficient-reproductions');
    expect(validateFinding(baseBug({ severity: 'S1', reproductions: 3 }))).toEqual([]);
  });

  it('requires 2 reproductions for an S2 bug', () => {
    expect(validateFinding(baseBug({ reproductions: 1 })).map((e) => e.code)).toContain(
      'insufficient-reproductions',
    );
  });

  it('lets a deterministic detector finding pass with a single reproduction', () => {
    expect(
      validateFinding(baseBug({ category: 'accessibility', oracle: 'standards', deterministic: true, reproductions: 1 })),
    ).toEqual([]);
  });

  it('requires evidence on a bug', () => {
    expect(validateFinding(baseBug({ evidence: [] })).map((e) => e.code)).toContain('no-evidence');
  });

  it('rejects a finding missing required fields', () => {
    const errors = validateFinding({ type: 'bug', title: 'x' });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]!.code).toBe('schema');
  });
});

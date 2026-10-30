import { describe, expect, it } from 'vitest';
import { AI_SHARE_OF_PRICE, periodEnd, periodStart, PLANS, planOf } from './plans.js';

describe('plans', () => {
  it("no plan's AI allowance passes its share of what the plan earns; free has none", () => {
    for (const p of Object.values(PLANS)) {
      if (p.id === 'internal') continue;
      expect(p.aiUsdPerMonth, p.id).not.toBeNull();
      expect(p.aiUsdPerMonth!, p.id).toBeLessThanOrEqual((p.priceUsd ?? 0) * AI_SHARE_OF_PRICE + 1e-9);
    }
    expect(PLANS.free.aiUsdPerMonth).toBe(0);
  });

  it('an unknown plan is an error, never a free plan', () => {
    expect(planOf('pro').scansPerMonth).toBe(300);
    expect(() => planOf('enterprise')).toThrow('unknown plan "enterprise"');
  });

  it('a month runs from the first UTC instant to the next, across the year end', () => {
    const late = new Date('2026-12-31T23:59:59Z');
    expect(periodStart(late).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(periodEnd(late).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

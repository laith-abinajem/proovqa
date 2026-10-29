import { describe, expect, it } from 'vitest';
import { speedChanges } from './speed-history.js';

const p = (lcp: number, bytes: number, role?: string) => ({ url: 'https://s.test/a', metrics: { lcp, bytes }, ...(role ? { role } : {}) });

describe('speedChanges', () => {
  it('compares with the median of earlier scans, and needs a big change', () => {
    const earlier = [p(1200, 900_000), p(1400, 950_000), p(5000, 1_000_000)]; // one slow outlier
    expect(speedChanges([p(1900, 1_100_000)], earlier)).toEqual([]);
    const out = speedChanges([p(3200, 2_400_000)], earlier);
    expect(out.map((c) => c.candidate.ruleId)).toEqual(['perf-slower-than-usual', 'perf-heavier-than-usual']);
    expect(out[0]!.candidate).toMatchObject({ observation: true, oracle: 'history' });
    expect(out[0]!.candidate.detail).toContain('usually 1.4 s');
    expect(out[1]!.candidate.detail).toContain('2.4 MB');
  });

  it('a page with no history, or seen as another account, is not compared', () => {
    expect(speedChanges([p(9000, 9_000_000)], [])).toEqual([]);
    expect(speedChanges([p(9000, 9_000_000, 'admin')], [p(1000, 100_000)])).toEqual([]);
  });
});

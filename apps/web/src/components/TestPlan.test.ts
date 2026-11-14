import { describe, expect, it } from 'vitest';
import type { Journeys } from '../api.js';
import { coveredShare, planRows } from './TestPlan.js';

const journey = (outcome: 'passed' | 'failed' | 'not-verified') => ({ name: 'j', verify: 'v', startUrl: 'https://a.test/', outcome, steps: [] });

describe('the test plan', () => {
  it('counts each part of the plan from what the scan covered', () => {
    const journeys: Journeys = { results: [journey('passed'), journey('failed'), journey('not-verified')], notes: [] };
    const rows = planRows(
      {
        pagesDiscovered: 20,
        pagesTested: 15,
        forms: { reports: [{ tested: true }, { tested: false }] },
        places: [{ role: 'owner', places: [{ name: 'A', entered: true }, { name: 'B', entered: false }], rows: [] }],
      },
      journeys,
    );
    expect(rows.map((r) => [r.done, r.of])).toEqual([
      [15, 20],
      [2, 3],
      [1, 2],
      [1, 2],
    ]);
    expect(rows[1]!.note).toBe('1 work · 1 broken · 1 not proven');
    // Each part weighs the same: (0.75 + 0.667 + 0.5 + 0.5) / 4.
    expect(coveredShare(rows)).toBe(60);
  });

  it('a scan that planned nothing has no share, rather than a share of nothing', () => {
    expect(coveredShare(planRows({}, null))).toBeNull();
  });

  it('never counts more tested than found', () => {
    expect(planRows({ pagesDiscovered: 3, pagesTested: 5 }, null)).toEqual([expect.objectContaining({ done: 3, of: 3 })]);
  });
});

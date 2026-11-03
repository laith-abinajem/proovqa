import type { Finding } from '@proov/core';
import { describe, expect, it } from 'vitest';
import type { GroupedFinding } from './findings.js';
import { aiTriage, parseVerdict, type ModelGateway } from './triage.js';

function group(type: Finding['type'], title: string): GroupedFinding {
  const finding = {
    id: title,
    fingerprint: title,
    type,
    title,
    url: 'https://x.test/p',
    category: 'content',
    severity: 'S3',
    confidence: 'medium',
    oracle: 'heuristic',
    owner: 'site',
    onCriticalFlow: false,
    env: {},
    steps: ['open the page'],
    expected: 'all good',
    actual: title,
    reproductions: 1,
    evidence: [],
    fixHint: 'x',
    historyStatus: 'new',
    customerStatus: 'open',
    deterministic: false,
  } as unknown as Finding;
  return { finding, ruleId: 'r', pageKeys: ['k'], pageUrls: ['https://x.test/p'] };
}

const reply = (p: string): string => {
  if (p.includes('cosmetic')) return '{"verdict":"not-user-facing","reason":"cosmetic only"}';
  if (p.includes('crash')) return 'here you go {"verdict":"bug","reason":"breaks the page"}';
  return '{"verdict":"unsure","reason":"cannot tell"}';
};

/** A fake gateway: replies from the prompt, or throws a named stop error after `budget` calls. */
function fakeGateway(budget = Infinity): ModelGateway {
  let calls = 0;
  return {
    run(req) {
      if (calls >= budget) {
        const e = new Error('cap');
        e.name = 'BudgetGuardError';
        throw e;
      }
      calls++;
      return Promise.resolve({ text: reply(req.prompt) });
    },
  };
}

describe('parseVerdict', () => {
  it('reads a verdict out of plain or wrapped JSON, rejects junk', () => {
    expect(parseVerdict('{"verdict":"bug"}')).toBe('bug');
    expect(parseVerdict('sure: {"verdict":"not-user-facing","reason":"x"}')).toBe('not-user-facing');
    expect(parseVerdict('nope')).toBeNull();
    expect(parseVerdict('{"verdict":"maybe"}')).toBeNull();
  });
});

describe('aiTriage', () => {
  it('moves a clear non-user-facing finding to observation, keeps bug and unsure under review', async () => {
    const groups = [group('needs-review', 'cosmetic spacing off'), group('needs-review', 'crash on save'), group('needs-review', 'odd wording')];
    const r = await aiTriage(fakeGateway(), groups);
    expect(r).toEqual({ reviewed: 3, movedToObservation: 1 });
    expect(groups.map((g) => g.finding.type)).toEqual(['observation', 'needs-review', 'needs-review']);
  });

  it('never touches a finding that is not needs-review', async () => {
    const groups = [group('bug', 'cosmetic but already a bug'), group('observation', 'cosmetic note')];
    const r = await aiTriage(fakeGateway(), groups);
    expect(r.reviewed).toBe(0);
    expect(groups.map((g) => g.finding.type)).toEqual(['bug', 'observation']);
  });

  it('respects the max cap', async () => {
    const groups = Array.from({ length: 5 }, (_, i) => group('needs-review', `cosmetic ${i}`));
    const r = await aiTriage(fakeGateway(), groups, { max: 2 });
    expect(r.reviewed).toBe(2);
    expect(r.movedToObservation).toBe(2);
  });

  it('stops cleanly when the gateway reports the budget is used up', async () => {
    const groups = [group('needs-review', 'cosmetic thing'), group('needs-review', 'cosmetic other')];
    const r = await aiTriage(fakeGateway(0), groups);
    expect(r).toEqual({ reviewed: 0, movedToObservation: 0 });
    expect(groups.every((g) => g.finding.type === 'needs-review')).toBe(true);
  });
});

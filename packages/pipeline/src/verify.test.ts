import type { Finding } from '@proov/core';
import { describe, expect, it } from 'vitest';
import type { GroupedFinding } from './findings.js';
import type { ModelGateway } from './triage.js';
import { aiVerify, parseVerdict } from './verify.js';

function group(opts: { type?: Finding['type']; title: string; deterministic?: boolean }): GroupedFinding {
  const finding = {
    id: opts.title, fingerprint: opts.title, type: opts.type ?? 'bug', title: opts.title, url: 'https://x.test/p',
    category: 'content', severity: 'S2', confidence: 'medium', oracle: 'heuristic', owner: 'site', onCriticalFlow: false,
    env: {}, steps: ['open the page'], expected: 'works', actual: opts.title, reproductions: 2, evidence: [],
    fixHint: 'x', historyStatus: 'new', customerStatus: 'open', deterministic: opts.deterministic ?? false,
  } as unknown as Finding;
  return { finding, ruleId: 'r', pageKeys: ['k'], pageUrls: ['https://x.test/p'] };
}

const reply = (p: string): string => {
  if (p.includes('false')) return '{"verdict":"not-a-bug","reason":"expected behaviour"}';
  if (p.includes('maybe')) return '{"verdict":"unsure","reason":"cannot tell"}';
  return '{"verdict":"confirmed","reason":"real defect"}';
};

function fakeGateway(reply: (p: string) => string, budget = Infinity): ModelGateway {
  let n = 0;
  return {
    run(req) {
      if (n >= budget) {
        const e = new Error('cap');
        e.name = 'BudgetGuardError';
        throw e;
      }
      n++;
      return Promise.resolve({ text: reply(req.prompt) });
    },
  };
}

describe('parseVerdict', () => {
  it('reads confirmed / not-a-bug / unsure and rejects junk', () => {
    expect(parseVerdict('{"verdict":"confirmed"}')).toBe('confirmed');
    expect(parseVerdict('ok {"verdict":"not-a-bug","reason":"x"}')).toBe('not-a-bug');
    expect(parseVerdict('nope')).toBeNull();
  });
});

describe('aiVerify', () => {
  it('demotes a confident not-a-bug to needs-review, keeps confirmed and unsure as bug', async () => {
    const groups = [group({ title: 'false alarm' }), group({ title: 'real crash' }), group({ title: 'maybe bug' })];
    const r = await aiVerify(fakeGateway(reply), groups);
    expect(r).toEqual({ verified: 3, demoted: 1 });
    expect(groups.map((g) => g.finding.type)).toEqual(['needs-review', 'bug', 'bug']);
  });

  it('leaves deterministic bugs and non-bug findings alone', async () => {
    const groups = [group({ title: 'false but deterministic', deterministic: true }), group({ type: 'needs-review', title: 'false review' })];
    const r = await aiVerify(fakeGateway(reply), groups);
    expect(r.verified).toBe(0);
    expect(groups.map((g) => g.finding.type)).toEqual(['bug', 'needs-review']);
  });

  it('keeps the bug when the reply is malformed (fail-safe)', async () => {
    const groups = [group({ title: 'false alarm' })];
    const r = await aiVerify(fakeGateway(() => 'garbage'), groups);
    expect(r).toEqual({ verified: 1, demoted: 0 });
    expect(groups[0]!.finding.type).toBe('bug');
  });

  it('respects the max cap and stops on budget', async () => {
    const many = Array.from({ length: 5 }, (_, i) => group({ title: `false ${i}` }));
    expect((await aiVerify(fakeGateway(reply), many, { max: 2 })).verified).toBe(2);
    const r = await aiVerify(fakeGateway(reply, 0), [group({ title: 'false alarm' })]);
    expect(r).toEqual({ verified: 0, demoted: 0 });
  });
});

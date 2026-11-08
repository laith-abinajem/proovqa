import { anonymityHits } from '@proov/experience';
import type { Finding } from '@proov/core';
import { describe, expect, it } from 'vitest';
import { abstractFindings, lessonFrom, siteWords } from './abstract.js';
import type { GroupedFinding } from './findings.js';
import type { ModelGateway } from './triage.js';

function group(type: Finding['type'], title: string, ruleId = 'journey-failed'): GroupedFinding {
  const finding = {
    id: title, fingerprint: title, type, title, url: 'https://x.test/p', category: 'content', severity: 'S2',
    confidence: 'medium', oracle: 'heuristic', owner: 'site', onCriticalFlow: false, env: {},
    steps: ['open the page'], expected: 'saved', actual: 'not saved', reproductions: 2, evidence: [],
    fixHint: 'x', historyStatus: 'new', customerStatus: 'open', deterministic: false,
  } as unknown as Finding;
  return { finding, ruleId, pageKeys: ['k'], pageUrls: ['https://x.test/p'] };
}

const GOOD = JSON.stringify({
  title: 'A save looks done but stores nothing',
  kind: ['crm'],
  area: 'forms',
  symptom: 'A form submits with no error but nothing is saved',
  trigger: 'Submit a create form, then reopen the record',
  cause: 'validation',
  catch: 'Submit, reopen, compare every field with what was entered',
  oracle: 'A form stores the data or says why not',
  check: 'deterministic',
  safety: 'test-data',
  severity: 'S1',
  detectable: true,
  proov: 'partly',
  proovIdea: 'Read the record back after a save',
});

describe('lessonFrom', () => {
  it('builds a valid anonymous lesson and fills id/seen/negative', () => {
    const l = lessonFrom(`sure: ${GOOD}`, 'my-id');
    expect(l).not.toBeNull();
    expect(l!.id).toBe('my-id');
    expect(l!.seen).toBe(1);
    expect(l!.negative).toBe(false);
    expect(anonymityHits(l!)).toEqual([]);
  });

  it('accepts kind written as a bare string', () => {
    const l = lessonFrom(JSON.stringify({ ...JSON.parse(GOOD), kind: 'crm' }), 'id');
    expect(l).not.toBeNull();
    expect(l!.kind).toEqual(['crm']);
  });

  it('learns nothing from a bug Proov already catches', () => {
    expect(lessonFrom(JSON.stringify({ ...JSON.parse(GOOD), proov: 'yes', proovIdea: 'x' }), 'id')).toBeNull();
  });

  it('rejects junk, a bad enum, a missing field, and a non-anonymous lesson', () => {
    expect(lessonFrom('not json', 'id')).toBeNull();
    expect(lessonFrom(JSON.stringify({ ...JSON.parse(GOOD), area: 'nope' }), 'id')).toBeNull();
    expect(lessonFrom(JSON.stringify({ ...JSON.parse(GOOD), symptom: '' }), 'id')).toBeNull();
    expect(lessonFrom(JSON.stringify({ ...JSON.parse(GOOD), proov: 'no', proovIdea: '' }), 'id')).toBeNull();
    expect(lessonFrom(JSON.stringify({ ...JSON.parse(GOOD), title: 'A bug like crm-core had' }), 'id')).toBeNull();
    // The tested site's own name, from its address, never goes into a lesson another site's report may show.
    expect(siteWords('https://shop.acmetrading.com/checkout')).toEqual(['acmetrading']);
    expect(lessonFrom(JSON.stringify({ ...JSON.parse(GOOD), symptom: 'Acmetrading checkout shows a blank total' }), 'id', ['acmetrading'])).toBeNull();
    expect(lessonFrom(GOOD, 'id', ['acmetrading'])).not.toBeNull();
  });
});

function fakeGateway(reply: string, budget = Infinity): ModelGateway {
  let n = 0;
  return {
    run() {
      if (n >= budget) {
        const e = new Error('cap');
        e.name = 'BudgetGuardError';
        throw e;
      }
      n++;
      return Promise.resolve({ text: reply });
    },
  };
}

describe('abstractFindings', () => {
  it('abstracts only confirmed bugs, into anonymous lessons with unique ids', async () => {
    const groups = [group('bug', 'save loses data'), group('needs-review', 'maybe a bug'), group('bug', 'save loses data')];
    const r = await abstractFindings(fakeGateway(GOOD), groups, 'crm');
    expect(r.reviewed).toBe(2);
    expect(r.lessons).toHaveLength(2);
    expect(new Set(r.lessons.map((l) => l.id)).size).toBe(2);
  });

  it('learns from surprises only: what a fixed check finds, Proov already knows to look for', async () => {
    const asked: string[] = [];
    const gateway = { run: async (req: { prompt: string }) => (asked.push(req.prompt), { text: GOOD }) } as never;
    const r = await abstractFindings(gateway, [group('bug', 'missing security header', 'sec-hsts-missing'), group('bug', 'Back does not leave the page', 'ui-back-button-trapped'), group('bug', 'a main journey fails')], 'crm');
    expect(r.reviewed).toBe(1);
    expect(asked.join('\n')).toContain('a main journey fails');
    expect(asked.join('\n')).not.toContain('missing security header');
    expect(asked.join('\n')).not.toContain('Back does not leave');
  });

  it('drops a malformed reply but keeps reviewing', async () => {
    const groups = [group('bug', 'one'), group('bug', 'two')];
    const r = await abstractFindings(fakeGateway('garbage'), groups, 'crm');
    expect(r.reviewed).toBe(2);
    expect(r.lessons).toHaveLength(0);
  });

  it('stops when the budget is used up', async () => {
    const groups = [group('bug', 'one'), group('bug', 'two')];
    const r = await abstractFindings(fakeGateway(GOOD, 0), groups, 'crm');
    expect(r).toEqual({ lessons: [], reviewed: 0 });
  });
});

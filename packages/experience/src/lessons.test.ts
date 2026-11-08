import { describe, expect, it } from 'vitest';
import { AREAS, anonymityHits, assertAnonymous, loadLessons, teachesProov, type Lesson } from './lessons.js';

const sample: Lesson = {
  id: 'x',
  title: 'A save looks done but stores nothing',
  kind: ['crm'],
  area: 'forms',
  symptom: 'A form submits with no error but nothing is saved',
  trigger: 'Submit a create form, then reopen the record',
  cause: 'validation',
  catch: 'Submit, reopen, compare every field',
  oracle: 'A form stores the data or says why not',
  check: 'deterministic',
  safety: 'test-data',
  severity: 'S1',
  detectable: true,
  proov: 'yes',
  proovIdea: '',
  negative: false,
  seen: 30,
};

describe('the shipped lessons library', () => {
  it('loads, is non-trivial, and every lesson is well-formed and anonymous', async () => {
    const lessons = await loadLessons();
    expect(lessons.length).toBeGreaterThanOrEqual(20);
    for (const l of lessons) {
      expect(anonymityHits(l)).toEqual([]);
      expect(AREAS).toContain(l.area);
      expect(l.proov === 'yes' || l.proovIdea.length > 0).toBe(true);
      expect(l.seen).toBeGreaterThan(0);
    }
  });

  it('has unique ids', async () => {
    const lessons = await loadLessons();
    expect(new Set(lessons.map((l) => l.id)).size).toBe(lessons.length);
  });
});

describe('anonymity guard', () => {
  it('passes a clean lesson', () => {
    expect(() => assertAnonymous(sample)).not.toThrow();
  });

  it('catches a ticket reference, a repo name and an org name', () => {
    expect(anonymityHits({ ...sample, symptom: 'broken like #5084' })).not.toEqual([]);
    expect(anonymityHits({ ...sample, trigger: 'seen in crm-core first' })).not.toEqual([]);
    expect(anonymityHits({ ...sample, title: 'a ShopHawk bug' })).not.toEqual([]);
    for (const leak of ['see https://shop.test/x', 'on acme.com checkout', 'mail sara@acme.test', 'call +966 55 123 4567', 'order 1048576 failed', 'www.acme']) {
      expect(anonymityHits({ ...sample, symptom: leak }), leak).not.toEqual([]);
    }
    expect(anonymityHits({ ...sample, symptom: 'the main content paints after 4 s on a 3G phone' })).toEqual([]);
    expect(() => assertAnonymous({ ...sample, catch: 'repro from acme-llc' })).toThrow(/anonymous/);
  });
});

describe('a lesson worth learning', () => {
  it('is a bug Proov misses or partly catches, with the check that would catch it named', () => {
    expect(teachesProov({ proov: 'no', proovIdea: 'press save twice' })).toBe(true);
    expect(teachesProov({ proov: 'partly', proovIdea: 'check the total' })).toBe(true);
    expect(teachesProov({ proov: 'yes', proovIdea: 'anything' })).toBe(false);
    expect(teachesProov({ proov: 'no', proovIdea: '  ' })).toBe(false);
  });
});

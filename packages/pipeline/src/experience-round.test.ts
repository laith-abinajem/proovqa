import type { Lesson } from '@proov/experience';
import { describe, expect, it } from 'vitest';
import { inferKinds, recommendedChecks } from './experience-round.js';

function lesson(p: Partial<Lesson>): Lesson {
  return {
    id: p.id ?? 'id',
    title: p.title ?? 'title',
    kind: p.kind ?? ['crm'],
    area: p.area ?? 'forms',
    symptom: p.symptom ?? 'a symptom',
    trigger: 'trigger',
    cause: 'validation',
    catch: p.catch ?? 'how to catch it',
    oracle: 'works',
    check: 'deterministic',
    safety: 'test-data',
    severity: p.severity ?? 'S2',
    detectable: p.detectable ?? true,
    proov: p.proov ?? 'no',
    proovIdea: p.proovIdea ?? 'an idea',
    negative: p.negative ?? false,
    seen: p.seen ?? 1,
  };
}

describe('inferKinds', () => {
  it('maps a known platform to a kind, always including any', () => {
    expect(inferKinds({ platform: 'Shopify' })).toEqual(expect.arrayContaining(['any', 'shop']));
  });
  it('falls back to a broad set when the platform is unknown', () => {
    expect(inferKinds(null)).toEqual(expect.arrayContaining(['any', 'crm', 'admin', 'booking']));
  });
});

describe('recommendedChecks', () => {
  it('keeps matching, detectable, positive lessons and ranks not-yet-caught and most-seen first', () => {
    const lessons = [
      lesson({ id: 'caught', title: 'caught', proov: 'yes', seen: 99 }),
      lesson({ id: 'partly', title: 'partly', proov: 'partly', seen: 1 }),
      lesson({ id: 'new-often', title: 'new-often', proov: 'no', seen: 50 }),
      lesson({ id: 'new-rare', title: 'new-rare', proov: 'no', seen: 2 }),
      lesson({ id: 'cosmetic', title: 'cosmetic', negative: true }),
      lesson({ id: 'internal', title: 'internal', detectable: false }),
      lesson({ id: 'other-kind', title: 'other-kind', kind: ['shop'] }),
    ];
    const out = recommendedChecks(lessons, { platform: null }).map((o) => o.title);
    expect(out).toEqual(['new-often', 'new-rare', 'partly', 'caught']);
  });

  it('maps fields and respects max', () => {
    const lessons = Array.from({ length: 10 }, (_, i) => lesson({ id: `l${i}`, title: `t${i}`, catch: `c${i}`, proovIdea: `w${i}`, proov: 'no', seen: 10 - i }));
    const out = recommendedChecks(lessons, { platform: null }, 3);
    expect(out).toHaveLength(3);
    expect(out[0]).toEqual({ title: 't0', how: 'c0', why: 'w0', severity: 'S2' });
  });

  it('uses symptom as why when there is no proovIdea', () => {
    const [c] = recommendedChecks([lesson({ proov: 'yes', proovIdea: '', symptom: 'the symptom' })], { platform: null });
    expect(c!.why).toBe('the symptom');
  });
});

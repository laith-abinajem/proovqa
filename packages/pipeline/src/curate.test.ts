import { exactKey, simHash, type Lesson } from '@proov/experience';
import { describe, expect, it } from 'vitest';
import { curate, lessonText, type LessonStore, type Verdict } from './curate.js';

function lesson(id: string, title: string): Lesson {
  return {
    id,
    title,
    kind: ['crm'],
    area: 'forms',
    symptom: `symptom of ${title}`,
    trigger: `trigger ${title}`,
    cause: 'validation',
    catch: `catch ${title}`,
    oracle: 'works',
    check: 'deterministic',
    safety: 'test-data',
    severity: 'S2',
    detectable: true,
    proov: 'partly',
    proovIdea: 'do a thing',
    negative: false,
    seen: 1,
  };
}

function fakeStore(seedTexts: string[] = []): LessonStore & { rows: Array<{ id: string; status: string }>; bumped: string[] } {
  const seen = seedTexts.map((t, i) => ({ id: `seed-${i}`, simhash: simHash(t), exact: exactKey(t) }));
  const rows: Array<{ id: string; status: string }> = [];
  const bumped: string[] = [];
  return {
    rows,
    bumped,
    all: () => Promise.resolve(seen.slice()),
    bumpSeen: (id) => {
      bumped.push(id);
      return Promise.resolve();
    },
    add: (row) => {
      rows.push({ id: row.lesson.id, status: row.status });
      return Promise.resolve();
    },
  };
}

const grader = (map: Record<string, Verdict>): ((l: Lesson) => Promise<Verdict>) => (l) => Promise.resolve(map[l.id] ?? 'unsure');

describe('curate', () => {
  it('merges a candidate that matches the library instead of adding it', async () => {
    const dup = lesson('x', 'save loses data');
    const store = fakeStore([lessonText(dup)]);
    const r = await curate(store, [dup], grader({}));
    expect(r).toEqual({ nothingNew: 0, merged: 1, accepted: 0, rejected: 0, pending: 0 });
    expect(store.bumped).toEqual(['seed-0']);
    expect(store.rows).toHaveLength(0);
  });

  it('routes a novel lesson by the grade: accept, reject, pending', async () => {
    const store = fakeStore();
    const cands = [lesson('a', 'alpha'), lesson('b', 'beta'), lesson('c', 'gamma')];
    const r = await curate(store, cands, grader({ a: 'accept', b: 'reject', c: 'unsure' }));
    expect(r).toEqual({ nothingNew: 0, merged: 0, accepted: 1, rejected: 1, pending: 1 });
    expect(store.rows).toEqual([
      { id: 'a', status: 'accepted' },
      { id: 'b', status: 'rejected' },
      { id: 'c', status: 'pending' },
    ]);
  });

  it('dedups duplicates inside one batch', async () => {
    const store = fakeStore();
    const cands = [lesson('a', 'same thing'), lesson('a2', 'same thing')];
    const r = await curate(store, cands, grader({ a: 'accept' }));
    expect(r.accepted).toBe(1);
    expect(r.merged).toBe(1);
    expect(store.rows).toEqual([{ id: 'a', status: 'accepted' }]);
  });

  it('never stores, grades or counts as seen a lesson Proov already catches or has no check for', async () => {
    const caught = { ...lesson('y', 'already caught'), proov: 'yes' as const, proovIdea: '' };
    const noIdea = { ...lesson('n', 'no check named'), proovIdea: '  ' };
    const store = fakeStore([lessonText(caught)]);
    const graded: string[] = [];
    const r = await curate(store, [caught, noIdea], (l) => {
      graded.push(l.id);
      return Promise.resolve('accept');
    });
    expect(r).toEqual({ nothingNew: 2, merged: 0, accepted: 0, rejected: 0, pending: 0 });
    expect(graded).toEqual([]);
    expect(store.rows).toEqual([]);
    expect(store.bumped).toEqual([]);
  });
});

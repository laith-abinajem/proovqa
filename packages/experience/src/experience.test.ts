import { describe, expect, it } from 'vitest';
import { auditSample, judgeBatch, wilsonLow } from './audit.js';
import { labelOf, reportOf } from './corpus.js';
import { bitsApart, Deduper, exactKey, simHash } from './dedupe.js';
import { GroupCounter } from './rank.js';
import { notABug } from './triage.js';

const report = `Search on the customers page returns no rows when the name has capital letters.
Steps: open Customers, type "Haddad" in the search box. Expected: the row with Mona Haddad. Actual: the list is empty.`;

describe('duplicates', () => {
  it('the same report with other case, spaces, numbers or addresses is an exact duplicate', () => {
    expect(exactKey(report)).toBe(exactKey(report.toUpperCase().replace(/ /g, '  ')));
    expect(exactKey('Order 1234 fails at https://a.test/x')).toBe(exactKey('order 98 fails at https://b.test/y'));
  });

  it('a near-copy (a word changed) is within a few bits; another report is far', () => {
    const near = report.replace('returns no rows', 'returns zero rows');
    expect(bitsApart(simHash(report), simHash(near))).toBeLessThanOrEqual(12);
    expect(bitsApart(simHash(report), simHash('The checkout button does nothing on Safari when the cart has a coupon applied and the total is zero.'))).toBeGreaterThan(12);
  });

  it('keeps the first of each, and says which one each duplicate repeats', () => {
    const d = new Deduper();
    expect(d.add('a', report)).toBe(true);
    expect(d.add('b', report.replace(/\s+/g, ' '))).toBe(false);
    expect(d.add('c', 'A different bug: the invoice PDF shows the total twice on the second page.')).toBe(true);
    expect(d.result).toMatchObject({ kept: ['a', 'c'], exact: 1 });
    expect(d.result.duplicateOf.get('b')).toBe('a');
  });

  it('twenty thousand different reports stay twenty thousand, in one pass', () => {
    // Twelve words each, drawn from 400 (a fixed sequence, so the test is the same every run).
    // mulberry32: a small generator whose low bits do not repeat on a short cycle.
    let seed = 7;
    const next = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (t ^ (t >>> 14)) >>> 0;
    };
    const vocab = Array.from({ length: 400 }, (_, i) => `w${i.toString(36)}x${'abcdefghij'[i % 10]}`.replace(/\d/g, (d) => 'klmnopqrst'[Number(d)]!));
    const d = new Deduper();
    for (let i = 0; i < 20_000; i++) d.add(`r${i}`, Array.from({ length: 12 }, () => vocab[next() % vocab.length]).join(' '));
    expect(d.result.kept.length).toBe(20_000);
    // And each, filed again with other spacing and case, is caught as a copy.
    seed = 7;
    const again = new Deduper();
    for (let i = 0; i < 2000; i++) {
      const text = Array.from({ length: 12 }, () => vocab[next() % vocab.length]).join(' ');
      again.add(`r${i}`, text);
      again.add(`copy${i}`, ` ${text.toUpperCase()}  `);
    }
    expect(again.result).toMatchObject({ exact: 2000 });
    expect(again.result.kept).toHaveLength(2000);
  });
});

describe('not a bug', () => {
  it('feature requests, chores, docs and empty reports are set aside; a bug is not', () => {
    expect(notABug({ title: 'Add dark mode', body: '…', labels: ['enhancement'] })).toBe('label "enhancement"');
    expect(notABug({ title: 'chore(i18n): remove unused strings', body: '', labels: [] })).toBe('title says it is not a bug report');
    expect(notABug({ title: '[Feature Request] export to Excel', body: 'please', labels: [] })).toBe('title says it is not a bug report');
    expect(notABug({ title: 'x', body: '', labels: [] })).toBe('empty');
    expect(notABug({ title: 'Search returns no rows', body: report, labels: ['bug'] })).toBeNull();
  });
});

describe('groups', () => {
  it('ranked by what a new check would win: missed or partly caught, and detectable', () => {
    const c = new GroupCounter();
    const add = (group: string, caught: 'yes' | 'partly' | 'no', detectable: boolean, n = 1) => {
      for (let i = 0; i < n; i++) c.add({ id: `${group}${i}${caught}`, group, caught, detectable, notABug: false });
    };
    add('page-wont-load', 'yes', true, 50);
    add('page-wont-load', 'no', true, 5);
    add('list-search', 'no', true, 20);
    add('reports-charts', 'no', false, 40);
    c.add({ id: 'x', group: 'spam', caught: 'no', detectable: false, notABug: true });
    expect(c.ranked().map((g) => [g.group, g.winnable])).toEqual([
      ['list-search', 20],
      ['page-wont-load', 5],
      ['reports-charts', 0],
    ]);
    expect(c.notBugs).toBe(1);
  });

  it('reads the shapes the collection writes', () => {
    expect(reportOf({ n: 3, url: 'https://github.com/a/b/issues/1', from: 'wc', title: 'T', body: 'B', labels: ['bug', 2] })).toEqual({ id: 'https://github.com/a/b/issues/1', source: 'wc', title: 'T', body: 'B', labels: ['bug'] });
    expect(labelOf({ url: 'u', group: 'form-input', catch_today: 'partly', outside_detectable: 'yes', kind: 'crm' })).toEqual({ id: 'u', group: 'form-input', caught: 'partly', detectable: true, kind: 'crm', notABug: false });
    expect(labelOf({ url: 'u', catch_today: 'maybe' })).toBeNull();
  });
});

describe('checking the reader', () => {
  it('the sample is the same every time for the same batch, and another seed gives another', () => {
    const ids = Array.from({ length: 1000 }, (_, i) => `id${i}`);
    expect(auditSample(ids)).toEqual(auditSample([...ids].reverse()));
    expect(auditSample(ids)).toHaveLength(200);
    expect(auditSample(ids, 200, 'other')).not.toEqual(auditSample(ids));
  });

  it('a batch is used only when the share right is high enough with 95% confidence', () => {
    expect(wilsonLow(0, 0)).toBe(0);
    expect(wilsonLow(190, 200)).toBeCloseTo(0.91, 2);
    expect(judgeBatch(Array.from({ length: 200 }, (_, i) => i >= 10))).toMatchObject({ checked: 200, right: 190, accepted: true });
    // 9 of 10 right is 90%, but ten checks prove little.
    expect(judgeBatch([true, true, true, true, true, true, true, true, true, false]).accepted).toBe(false);
    expect(judgeBatch(Array.from({ length: 200 }, (_, i) => i >= 40)).accepted).toBe(false);
  });
});

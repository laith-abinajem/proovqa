// A scan that asked waits for the answers a few minutes at most, and stops waiting once all are in. Needs Postgres (proov_test).

import type { ScanQuestion } from '@proov/core';
import { createDb, schema } from '@proov/db';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createScan } from './project.js';
import { answerScan, askQuestions, waitForAnswers } from './questions.js';
import { freshSite, TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const SITE = 'https://asking-garage.test';
const asked: ScanQuestion[] = [
  { id: 'q1', ask: 'Which VIN may a test vehicle use?', why: '', options: [], for: [1] },
  { id: 'q2', ask: 'Which service should a test appointment use?', why: '', options: ['Oil change'], for: [2] },
];

let scanId = '';
beforeEach(async () => {
  await freshSite(db, SITE);
  scanId = await createScan(db, SITE, { ask: true });
  await db.update(schema.scans).set({ status: 'running' }).where(eq(schema.scans.id, scanId));
  await askQuestions(db, scanId, asked);
});

describe('waiting for the answers', () => {
  it('ends as soon as every question is answered or let go, and each look keeps the scan alive', async () => {
    const ticks: number[] = [];
    let looks = 0;
    const got = await waitForAnswers(db, scanId, {
      until: Date.now() + 60_000,
      going: () => true,
      tick: async (_left, open) => void ticks.push(open),
      pause: async () => {
        looks++;
        if (looks === 1) await answerScan(db, scanId, { answers: [{ id: 'q1', answer: '1HGCM82633A004352' }] });
        if (looks === 2) await answerScan(db, scanId, { skip: true });
      },
    });
    expect(got.map((q) => [q.id, q.answer, q.skipped])).toEqual([
      ['q1', '1HGCM82633A004352', undefined],
      ['q2', undefined, true],
    ]);
    expect(ticks).toEqual([2, 1]);
  });

  it('goes on without them when its time is up, or the scan is stopping', async () => {
    let t = 0;
    const late = await waitForAnswers(db, scanId, { until: 9_000, now: () => (t += 4000), going: () => true, tick: async () => {}, pause: async () => {} });
    expect(late.every((q) => !q.answer && !q.skipped)).toBe(true);
    expect(t).toBe(12_000);
    let paused = 0;
    await waitForAnswers(db, scanId, { until: Date.now() + 60_000, going: () => false, tick: async () => {}, pause: async () => void paused++ });
    expect(paused).toBe(0);
  });
});

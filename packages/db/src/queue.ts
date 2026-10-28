// Postgres-backed job queue. No Redis: jobs live in the `jobs` table and workers claim them
// with FOR UPDATE SKIP LOCKED, so several workers never take the same job.

import { eq, sql } from 'drizzle-orm';
import type { Db } from './index.js';
import { jobs } from './schema.js';

export interface Job {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  attempts: number;
}

export async function enqueue(db: Db, type: string, payload: Record<string, unknown>): Promise<string> {
  const [row] = await db.insert(jobs).values({ type, payload }).returning({ id: jobs.id });
  return row!.id;
}

/** Atomically claim the oldest runnable job of a type. Returns null when the queue is empty.
 *  A running job whose lock has not been refreshed for `staleMs` belongs to a crashed worker
 *  and is reclaimed; live workers refresh it with heartbeat() (see HEARTBEAT_MS). */
export async function claim(db: Db, type: string, staleMs = 5 * 60_000): Promise<Job | null> {
  const staleBefore = new Date(Date.now() - staleMs).toISOString();
  const rows = await db.execute(sql`
    UPDATE jobs SET status = 'running', locked_at = now(), attempts = attempts + 1
    WHERE id = (
      SELECT id FROM jobs
      WHERE type = ${type}
        AND run_after <= now()
        AND (status = 'queued' OR (status = 'running' AND locked_at < ${staleBefore}::timestamptz))
      ORDER BY created_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING id, type, payload, attempts
  `);
  const r = (rows as unknown as Job[])[0];
  return r ?? null;
}

/** How often a worker refreshes the lock of the job it is running (well under claim's staleMs). */
export const HEARTBEAT_MS = 60_000;

/** Refresh the lock of a running job so long scans are not reclaimed by another worker. */
export async function heartbeat(db: Db, id: string): Promise<void> {
  await db.update(jobs).set({ lockedAt: new Date() }).where(sql`${jobs.id} = ${id} AND ${jobs.status} = 'running'`);
}

export async function complete(db: Db, id: string): Promise<void> {
  await db.update(jobs).set({ status: 'done', lockedAt: null }).where(eq(jobs.id, id));
}

/** Mark failed; retry with backoff until maxAttempts, then leave it failed. */
export async function fail(db: Db, job: Job, error: string, maxAttempts = 2): Promise<void> {
  if (job.attempts < maxAttempts) {
    const runAfter = new Date(Date.now() + 30_000 * job.attempts);
    await db
      .update(jobs)
      .set({ status: 'queued', lockedAt: null, lastError: error, runAfter })
      .where(eq(jobs.id, job.id));
  } else {
    await db.update(jobs).set({ status: 'failed', lockedAt: null, lastError: error }).where(eq(jobs.id, job.id));
  }
}

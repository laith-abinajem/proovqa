// Queue worker loop: claims 'scan' jobs from Postgres and runs them one at a time
// (browser scans are CPU/RAM heavy). Used by apps/worker and, in local dev, embedded in the API.

import { claim, complete, enqueue, fail, heartbeat, HEARTBEAT_MS, type Db } from '@proov/db';
import { takeScan } from './plan-limits.js';
import { createScan, type ScanOptions } from './project.js';
import { runScan, type RunOptions } from './scan.js';

/** Queues a scan for an organization, inside its plan: one of the month's scans is taken first
 *  (PlanLimitError when none is left or the page count is over the plan). */
export async function queueScan(db: Db, target: string, options: ScanOptions, from: { orgId: string; monitorId?: string }): Promise<string> {
  const slot = await takeScan(db, from.orgId, options);
  try {
    const scanId = await createScan(db, target, options, from);
    await enqueue(db, 'scan', { scanId });
    return scanId;
  } catch (e) {
    await slot.release();
    throw e;
  }
}

export interface WorkerHandle {
  stop: () => Promise<void>;
}

export function startWorker(opts: RunOptions & { pollMs?: number; log?: (m: string) => void; concurrency?: number }): WorkerHandle {
  let running = true;
  const current = new Set<Promise<void>>();
  const log = opts.log ?? ((m: string) => console.log(m));

  // `concurrency` loops each claim and run one scan at a time; jobs are claimed with
  // FOR UPDATE SKIP LOCKED, so two loops (or two worker processes) never take the same scan.
  const loop = async () => {
    while (running) {
      let job = null;
      try {
        job = await claim(opts.db, 'scan');
      } catch (e) {
        log(`  [worker] queue error: ${(e as Error).message}`);
      }
      if (!job) {
        await new Promise((r) => setTimeout(r, opts.pollMs ?? 1500));
        continue;
      }
      const claimed = job;
      const scanId = String(claimed.payload['scanId']);
      log(`  [worker] scan ${scanId} started`);
      const t0 = Date.now();
      const beat = setInterval(() => {
        heartbeat(opts.db, claimed.id).catch((e: unknown) => log(`  [worker] heartbeat failed for scan ${scanId}: ${(e as Error).message}`));
      }, HEARTBEAT_MS);
      const run = (async () => {
        try {
          const res = await runScan(scanId, opts);
          await complete(opts.db, claimed.id);
          log(`  [worker] scan ${scanId} ${res.status} in ${Math.round((Date.now() - t0) / 1000)}s — ${res.findingCount} findings, ${res.pagesTested} pages${res.error ? ` (${res.error})` : ''}`);
        } catch (e) {
          await fail(opts.db, claimed, (e as Error).message);
          log(`  [worker] scan ${scanId} crashed: ${(e as Error).message}`);
        } finally {
          clearInterval(beat);
        }
      })();
      current.add(run);
      await run;
      current.delete(run);
    }
  };
  const loops = Array.from({ length: Math.max(1, opts.concurrency ?? 1) }, () => loop());

  return {
    stop: async () => {
      running = false;
      await Promise.all([...current]);
      await Promise.all(loops);
    },
  };
}

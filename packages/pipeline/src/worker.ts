// Queue worker loop: claims 'scan' jobs from Postgres and runs them one at a time
// (browser scans are CPU/RAM heavy). Used by apps/worker and, in local dev, embedded in the API.

import { abandonStale, claim, complete, enqueue, fail, heartbeat, HEARTBEAT_MS, MAX_ATTEMPTS, type Db } from '@proov/db';
import { takeScan } from './plan-limits.js';
import { createScan, type ScanOptions } from './project.js';
import { closeBrowsers, inBrowserScope, type BrowserSession } from '@proov/browser';
import { failScan, runScan, type RunOptions } from './scan.js';

/** Queues a scan for an organization, inside its plan: one of the month's scans is taken first
 *  (PlanLimitError when none is left), and pages over the plan are brought down to it (`note`). */
export async function queueScan(db: Db, target: string, options: ScanOptions, from: { orgId: string; monitorId?: string }): Promise<{ scanId: string; note?: string }> {
  const slot = await takeScan(db, from.orgId, options);
  try {
    const scanId = await createScan(db, target, slot.options, from);
    await enqueue(db, 'scan', { scanId });
    return { scanId, ...(slot.note ? { note: slot.note } : {}) };
  } catch (e) {
    await slot.release();
    throw e;
  }
}

export interface WorkerHandle {
  stop: () => Promise<void>;
}

/** The longest one scan may run before the worker stops it (SCAN_MAX_MINUTES). */
export const SCAN_MAX_MS = 120 * 60_000;

export function startWorker(
  opts: RunOptions & {
    pollMs?: number;
    log?: (m: string) => void;
    concurrency?: number;
    scanMaxMs?: number;
    /** When a stopped scan will not let go: ends the process for the supervisor to restart. */
    onStuck?: () => void;
  },
): WorkerHandle {
  let running = true;
  const current = new Set<Promise<void>>();
  const log = opts.log ?? ((m: string) => console.log(m));

  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

  // Scans whose worker stopped every time they ran (a page that crashes the browser) are not
  // tried again: they end failed, with the reason, and are never charged.
  const sweep = async () => {
    for (const job of await abandonStale(opts.db, 'scan')) {
      const scanId = String(job.payload['scanId']);
      await failScan(opts.db, scanId, `The scanner stopped ${job.attempts} times while running this scan, so it was not tried again. Run it again; if it stops the same way, the worker's log shows the error.`);
      log(`  [worker] scan ${scanId} abandoned after ${job.attempts} stopped runs`);
    }
  };

  const runOne = async (claimed: NonNullable<Awaited<ReturnType<typeof claim>>>) => {
    const scanId = String(claimed.payload['scanId']);
    log(`  [worker] scan ${scanId} started`);
    const t0 = Date.now();
    const beat = setInterval(() => {
      heartbeat(opts.db, claimed.id).catch((e: unknown) => log(`  [worker] heartbeat failed for scan ${scanId}: ${(e as Error).message}`));
    }, HEARTBEAT_MS);
    // Every browser the scan opens joins `browsers`, so a scan stuck on a page that never answers
    // can be stopped: past its time limit its browsers are closed, which ends what was waiting
    // on them, and the scan is failed with the reason.
    const browsers = new Set<BrowserSession>();
    const work = inBrowserScope(browsers, () => runScan(scanId, opts));
    const limitMs = opts.scanMaxMs ?? SCAN_MAX_MS;
    let timer: NodeJS.Timeout | undefined;
    const over = new Promise<'over'>((r) => (timer = setTimeout(() => r('over'), limitMs)));
    const first = await Promise.race([work.then(() => 'settled' as const, () => 'settled' as const), over]);
    clearTimeout(timer);
    if (first === 'over') {
      clearInterval(beat);
      const minutes = Math.round(limitMs / 60_000);
      log(`  [worker] scan ${scanId} ran past ${minutes} min — stopping it`);
      await failScan(opts.db, scanId, `The scan ran longer than ${minutes} minutes, so it was stopped — usually a page that never finishes loading or a script that never ends. Run it again with fewer pages, or tell Proov support.`);
      await fail(opts.db, claimed, `ran past ${minutes} min`, claimed.attempts);
      const stuck = await closeBrowsers(browsers);
      const settled = await Promise.race([work.then(() => true, () => true), pause(60_000).then(() => false)]);
      // Last resort: a browser that would not close or work that would not end is cleared by
      // ending this process; the supervisor starts a fresh one.
      if (stuck || !settled) {
        log(`  [worker] scan ${scanId} would not let go after it was stopped — ending this worker so it starts clean`);
        (opts.onStuck ?? (() => process.exit(1)))();
      }
      return;
    }
    try {
      const res = await work;
      await complete(opts.db, claimed.id);
      log(`  [worker] scan ${scanId} ${res.status} in ${Math.round((Date.now() - t0) / 1000)}s — ${res.findingCount} findings, ${res.pagesTested} pages${res.error ? ` (${res.error})` : ''}`);
    } catch (e) {
      const msg = (e as Error).message;
      log(`  [worker] scan ${scanId} crashed (run ${claimed.attempts} of ${MAX_ATTEMPTS}): ${msg}`);
      await fail(opts.db, claimed, msg);
      // The last run: the scan itself ends failed instead of showing "running" for ever.
      if (claimed.attempts >= MAX_ATTEMPTS) await failScan(opts.db, scanId, `The scan could not finish: ${msg}`);
    } finally {
      clearInterval(beat);
    }
  };

  // `concurrency` loops each claim and run one scan at a time; jobs are claimed with
  // FOR UPDATE SKIP LOCKED, so two loops (or two worker processes) never take the same scan.
  // Every round is guarded: a database that is briefly unreachable pauses the loop, never ends it.
  const loop = async () => {
    while (running) {
      try {
        await sweep();
        const job = await claim(opts.db, 'scan');
        if (!job) {
          await pause(opts.pollMs ?? 1500);
          continue;
        }
        const run = runOne(job);
        current.add(run);
        try {
          await run;
        } finally {
          current.delete(run);
        }
      } catch (e) {
        log(`  [worker] queue error: ${(e as Error).message} — trying again in 5 s`);
        await pause(5_000);
      }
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

/** Ends the process after `stop`: cleanly when it can, but a scan stuck on a page that never
 *  answers cannot hold the process for ever — after `ms` it exits anyway (its job goes back to
 *  the queue once its lock is stale, and the supervisor starts the process again). */
export function shutDownWithin(stop: () => Promise<void>, ms = 30_000): void {
  setTimeout(() => {
    console.error(`  stopping took longer than ${ms / 1000} s — exiting now`);
    process.exit(1);
  }, ms).unref();
  stop().then(
    () => process.exit(0),
    (e: unknown) => {
      console.error(`  stopping failed: ${(e as Error).message}`);
      process.exit(1);
    },
  );
}

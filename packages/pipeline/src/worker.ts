// Queue worker loop: claims 'scan' jobs from Postgres and runs them one at a time
// (browser scans are CPU/RAM heavy). Used by apps/worker and, in local dev, embedded in the API.

import { claim, complete, enqueue, fail, heartbeat, HEARTBEAT_MS, type Db } from '@proov/db';
import { createScan, type ScanOptions } from './project.js';
import { runScan, type RunOptions } from './scan.js';

export async function queueScan(db: Db, target: string, options: ScanOptions = {}, from: Parameters<typeof createScan>[3] = {}): Promise<string> {
  const scanId = await createScan(db, target, options, from);
  await enqueue(db, 'scan', { scanId });
  return scanId;
}

export interface WorkerHandle {
  stop: () => Promise<void>;
}

export function startWorker(opts: RunOptions & { pollMs?: number; log?: (m: string) => void }): WorkerHandle {
  let running = true;
  let current: Promise<void> | null = null;
  const log = opts.log ?? ((m: string) => console.log(m));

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
      const scanId = String(job.payload['scanId']);
      log(`  [worker] scan ${scanId} started`);
      const t0 = Date.now();
      const beat = setInterval(() => {
        heartbeat(opts.db, job!.id).catch((e: unknown) => log(`  [worker] heartbeat failed for scan ${scanId}: ${(e as Error).message}`));
      }, HEARTBEAT_MS);
      current = (async () => {
        try {
          const res = await runScan(scanId, opts);
          await complete(opts.db, job!.id);
          log(`  [worker] scan ${scanId} ${res.status} in ${Math.round((Date.now() - t0) / 1000)}s — ${res.findingCount} findings, ${res.pagesTested} pages${res.error ? ` (${res.error})` : ''}`);
        } catch (e) {
          await fail(opts.db, job!, (e as Error).message);
          log(`  [worker] scan ${scanId} crashed: ${(e as Error).message}`);
        } finally {
          clearInterval(beat);
        }
      })();
      await current;
      current = null;
    }
  };
  void loop();

  return {
    stop: async () => {
      running = false;
      if (current) await current;
    },
  };
}

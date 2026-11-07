// What a running scan's saved progress means to the person watching it.
import { SCAN_STEPS, type ScanStepKey } from '@proov/core';

const STAGE_STEP: Record<string, number> = { gatekeeper: 0, crawl: 1, site: 2, login: 2, plan: 2, browser: 3, light: 3, steps: 4, api: 4, verify: 5, store: 6, done: 7 };

/** Which of the seven steps on screen a stage belongs to; -1 before the scan begins. */
export const stepIndex = (stage?: string): number => (stage ? (STAGE_STEP[stage] ?? -1) : -1);

/** The watchdog closes a stuck browser after 5 minutes; well past that, nothing is left to wake it. */
const SLOW_MS = 60_000;
const STUCK_MS = 6 * 60_000;

export type Quiet = 'moving' | 'slow' | 'stuck';

/** How long since anything happened in the scan says whether it is working. */
export function quietness(activeAt: string | undefined, now = Date.now()): Quiet {
  if (!activeAt) return 'moving';
  const quiet = now - new Date(activeAt).getTime();
  return quiet >= STUCK_MS ? 'stuck' : quiet >= SLOW_MS ? 'slow' : 'moving';
}

const LIVE_MS = 30_000;

/** A picture is live only while it is fresh: the same picture a minute later is the last one taken. */
export const pictureIsLive = (liveAt: string | undefined, now = Date.now()): boolean => !!liveAt && now - new Date(liveAt).getTime() < LIVE_MS;

const STEP = new Map<ScanStepKey, (typeof SCAN_STEPS)[number]>(SCAN_STEPS.map((s) => [s.key, s]));

/** A check's name, from the list the scanner uses too. */
export const stepName = (key: ScanStepKey, lang: 'en' | 'ar'): string => STEP.get(key)?.[lang] ?? key;

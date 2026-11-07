// What a scan is doing after its page pass, and the watchdog that keeps any of it from blocking the rest:
// closing a browser that stopped answering frees what waits on it, and that step's own error handling goes on.
import { SCAN_STEPS, type ScanStepKey, type ScanStepView } from '@proov/core';
import type { ChecklistRow } from './checklist.js';

/** No browser request, AI call or progress for this long means a step is stuck. A page has its own
 *  shorter limits (150 s at most), and a slow step keeps moving, so this catches only a real hang. */
export const IDLE_MS = 5 * 60_000;
const TICK_MS = 5_000;
/** Time left for verifying and saving when a scan nears its limit. */
export const FINISH_MARGIN_MS = 10 * 60_000;

const PAGES_END = 60;
const STEPS_END = 90;

const LABEL = new Map<ScanStepKey, string>(SCAN_STEPS.map((s) => [s.key, s.en]));
const ORDER = SCAN_STEPS.map((s) => s.key) as ScanStepKey[];

export const stepLabel = (key: ScanStepKey): string => LABEL.get(key)!;

export type StopReason = 'asked' | 'time';

interface Row {
  key: ScanStepKey;
  state: ScanStepView['state'];
  began?: number;
  ms?: number;
  note?: string;
  /** It was cut short, so finishing does not make it done. */
  cut?: 'hung' | StopReason;
}

export class ScanSteps {
  private readonly rows = new Map<ScanStepKey, Row>(ORDER.map((key) => [key, { key, state: 'todo' }]));
  private readonly hung: string[] = [];
  private phase: 'before' | 'during' | 'after' = 'before';
  /** The step running now. */
  current: ScanStepKey | null = null;
  stopping: StopReason | null = null;
  lastActivity: number;

  constructor(
    private readonly onChange: () => void = () => {},
    private readonly now: () => number = Date.now,
    /** The running step was cut short: what it found may be its browser dying, not the site. */
    private readonly onCut: () => void = () => {},
  ) {
    this.lastActivity = now();
  }

  touch(): void {
    this.lastActivity = this.now();
  }

  /** Between the first step and the end of the last: what a person is shown as "the checks". */
  get during(): boolean {
    return this.phase === 'during';
  }

  idleFor(): number {
    return this.now() - this.lastActivity;
  }

  /** Steps this scan already knows it will not run, so nobody is told they might come. */
  ruleOut(keys: ScanStepKey[]): void {
    for (const key of keys) if (this.rows.get(key)?.state === 'todo') this.rows.delete(key);
  }

  /** Called only for a step that applies to this scan. False when the scan is stopping: it does not run. */
  begin(key: ScanStepKey): boolean {
    this.phase = 'during';
    this.finishCurrent();
    // Steps earlier in the order that never began do not apply here.
    for (const r of this.rows.values()) if (r.state === 'todo' && ORDER.indexOf(r.key) < ORDER.indexOf(key)) this.rows.delete(r.key);
    const row: Row = this.rows.get(key) ?? { key, state: 'todo' };
    this.rows.set(key, row);
    this.touch();
    if (this.stopping) {
      row.state = 'skipped';
      row.note = this.stopping;
    } else {
      row.state = 'active';
      row.began = this.now();
      this.current = key;
    }
    this.onChange();
    return !this.stopping;
  }

  /** The running step cannot go on, for a reason worth showing. */
  skip(note: string): void {
    const row = this.current && this.rows.get(this.current);
    if (row) {
      row.state = 'skipped';
      row.note = note;
      row.ms = this.now() - (row.began ?? this.now());
    }
    this.current = null;
    this.onChange();
  }

  /** The steps are over: the rest never applied. */
  end(): void {
    this.phase = 'after';
    this.finishCurrent();
    for (const r of this.rows.values()) if (r.state === 'todo') this.rows.delete(r.key);
  }

  /** Asked to stop cuts the running step short, even once out of time; out of time lets it finish. */
  stop(reason: StopReason): void {
    if (this.stopping !== 'asked') this.stopping = reason;
    const row = this.current && this.rows.get(this.current);
    if (row && reason === 'asked') row.cut = 'asked';
  }

  /** The browsers were closed because nothing moved: it goes in the report, and the verdict counts it. */
  markHung(idleMs: number): void {
    const minutes = Math.round(idleMs / 60_000);
    const row = this.current && this.rows.get(this.current);
    if (row) row.cut = 'hung';
    const what = this.current ? LABEL.get(this.current) : 'A page test';
    this.hung.push(`${what} stopped responding for ${minutes} minute${minutes === 1 ? '' : 's'}, so Proov closed its browser and moved on.`);
  }

  private finishCurrent(): void {
    const row = this.current && this.rows.get(this.current);
    if (row) {
      row.ms = this.now() - (row.began ?? this.now());
      row.state = row.cut ? 'skipped' : 'done';
      if (row.cut) {
        row.note = row.cut;
        this.onCut();
      }
    }
    this.current = null;
  }

  view(): ScanStepView[] {
    return ORDER.flatMap((key) => {
      const r = this.rows.get(key);
      if (!r) return [];
      return [{ key, state: r.state, ...(r.ms !== undefined ? { ms: r.ms } : {}), ...(r.state === 'active' && r.began ? { startedAt: new Date(r.began).toISOString() } : {}), ...(r.note ? { note: r.note } : {}) }];
    });
  }

  /** Between the end of the page pass and verifying: how far through the steps that can still run. */
  percent(): number {
    const list = [...this.rows.values()];
    if (!list.length) return STEPS_END;
    const finished = list.filter((r) => r.state === 'done' || r.state === 'skipped').length;
    const running = list.some((r) => r.state === 'active') ? 0.5 : 0;
    return PAGES_END + Math.round(((STEPS_END - PAGES_END) * (finished + running)) / list.length);
  }

  /** Did the scan end without doing what it set out to? */
  get unfinished(): boolean {
    return this.stopping !== null || this.hung.length > 0;
  }

  /** What the report's "not covered" says about this. */
  notCovered(): string[] {
    const out: string[] = [...this.hung];
    if (!this.stopping) return out;
    const left = [...this.rows.values()].filter((r) => r.note === 'asked' || r.note === 'time').map((r) => LABEL.get(r.key));
    const opening = this.stopping === 'asked' ? 'You stopped the scan' : 'The scan ran out of time';
    out.unshift(left.length ? `${opening}, so these did not finish: ${left.join(', ')}.` : `${opening}, so some pages or checks may not have run.`);
    return out;
  }
}

/** The go-live row of a scan that did not finish: as not testable it holds the verdict below Ready for good. */
export function unfinishedRow(steps: Pick<ScanSteps, 'notCovered'>): ChecklistRow {
  return { key: 'scan-finished', label: 'The scan ran to its end', blocking: true, state: 'not-testable', note: steps.notCovered().join(' ') };
}

export interface WatchOptions {
  idleMs?: number | undefined;
  tickMs?: number;
  /** After this, steps that have not begun are skipped, so verifying and saving still happen. */
  softLimitAt?: number | undefined;
  stopRequested: () => Promise<boolean>;
  openBrowsers: () => number;
  closeBrowsers: () => Promise<unknown>;
  /** Closes them and lets no new one open. */
  stopBrowsers: () => Promise<unknown>;
  /** Saves what the steps look like now, for the person watching. */
  flush: () => Promise<void>;
  log?: (m: string) => void;
  now?: () => number;
}

/** One look: is the scan asked to stop, out of time, or stuck? */
export async function watchTick(steps: ScanSteps, o: WatchOptions): Promise<void> {
  const now = (o.now ?? Date.now)();
  const idleMs = o.idleMs ?? IDLE_MS;
  if (steps.stopping !== 'asked' && (await o.stopRequested())) {
    steps.stop('asked');
    o.log?.('stop asked: closing the browsers and keeping what was found');
    steps.touch();
    await o.stopBrowsers();
  } else if (!steps.stopping && o.softLimitAt !== undefined && now >= o.softLimitAt) {
    steps.stop('time');
    o.log?.('near the time limit: skipping what has not begun');
  } else if (steps.idleFor() >= idleMs && o.openBrowsers() > 0) {
    steps.markHung(idleMs);
    o.log?.(`nothing moved for ${Math.round(idleMs / 1000)}s: closing the browsers`);
    steps.touch();
    await o.closeBrowsers();
  }
  await o.flush();
}

/** Starts looking; the function it returns stops it. A look that fails is logged, and the scan goes on. */
export function watchScan(steps: ScanSteps, o: WatchOptions): () => void {
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    watchTick(steps, o)
      .catch((e: unknown) => o.log?.(`the scan's watchdog failed once: ${(e as Error).message.split('\n')[0]}`))
      .finally(() => {
        busy = false;
      });
  }, o.tickMs ?? Math.min(TICK_MS, o.idleMs ?? IDLE_MS));
  timer.unref();
  return () => clearInterval(timer);
}

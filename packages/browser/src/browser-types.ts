import type { Category, Oracle, Severity } from '@proov/core';

// Same shape as @proov/detectors' DetectorCandidate (browser detectors produce candidates too).
export interface DetectorCandidate {
  detector: string;
  ruleId: string;
  category: Category;
  severity: Severity;
  oracle: Oracle;
  deterministic: boolean;
  title: string;
  locator: string;
  detail?: string;
  /** Fresh-context reproductions already performed by the detector (default 1). */
  reproductions?: number;
  /** Doubtful result: published under "Needs review", never as a bug. */
  needsReview?: boolean;
  /** Highlighted element screenshot (JPEG) — stored as evidence by the pipeline. */
  shot?: Uint8Array;
}

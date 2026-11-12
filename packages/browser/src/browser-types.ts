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
  /** True but minor/best-practice: published as an observation, never as a bug. */
  observation?: boolean;
  /** Whose problem it is when not the site's (a widget's, the store platform's): listed, never counted against the site's verdict. */
  owner?: 'platform' | 'third-party';
  /** Screen the issue shows on (mobile / tablet / desktop), when it is size-specific. */
  viewport?: string;
  /** What the visitor's browser must be set to for the problem to show (Arabic settings, dark
   *  mode, a slow phone…): the finding's first step, so a person can reproduce it. */
  setup?: string;
  /** The browser's language and time zone when it was seen, when not the scan's own. */
  locale?: string;
  timezone?: string;
  /** Highlighted element screenshot (JPEG) — stored as evidence by the pipeline. */
  shot?: Uint8Array;
}

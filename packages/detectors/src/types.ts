import type { Category, Oracle, Severity } from '@proov/core';

/** A pre-verification candidate produced by a detector. The pipeline later turns confirmed
 *  candidates into full Findings (with evidence, reproduction count, etc.). */
export interface DetectorCandidate {
  detector: string; // which detector fired
  ruleId: string; // stable id for the rule (e.g. 'seo-title-missing')
  category: Category;
  severity: Severity;
  oracle: Oracle;
  deterministic: boolean;
  title: string;
  locator: string; // CSS-ish pointer to where it was found
  detail?: string;
  /** Fresh-context reproductions already performed by the detector (default 1). */
  reproductions?: number;
  /** Doubtful result: published under "Needs review", never as a bug. */
  needsReview?: boolean;
  /** True but minor/best-practice: published as an observation, never as a bug. */
  observation?: boolean;
  /** Screen the issue shows on (mobile / tablet / desktop), when it is size-specific. */
  viewport?: string;
  /** Highlighted element screenshot (JPEG), attached by browser detectors. */
  shot?: Uint8Array;
}

export interface DetectorContext {
  url: string;
  /** Primary locale of the page, e.g. 'ar' | 'en' | 'fr'. */
  locale: string;
  /** Response headers, when available (for the passive-security detector). */
  headers?: Record<string, string>;
}

export type Detector = (html: string, ctx: DetectorContext) => DetectorCandidate[];

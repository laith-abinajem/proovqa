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
  /** Highlighted element screenshot (JPEG), attached by browser detectors. */
  shot?: Uint8Array;
}

export interface DetectorContext {
  url: string;
  /** Primary locale of the page, e.g. 'ar' | 'en' | 'fr'. */
  locale: string;
  /** Response headers, when available (for the passive-security detector). */
  headers?: Record<string, string>;
  /** The text a person can see on the page, when a browser read it: words the page's styles hide are not in it. */
  shownText?: string;
}

export type Detector = (html: string, ctx: DetectorContext) => DetectorCandidate[];

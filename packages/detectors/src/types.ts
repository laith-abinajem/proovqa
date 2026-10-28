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
}

export interface DetectorContext {
  url: string;
  /** Primary locale of the page, e.g. 'ar' | 'en' | 'fr'. */
  locale: string;
  /** Response headers, when available (for the passive-security detector). */
  headers?: Record<string, string>;
}

export type Detector = (html: string, ctx: DetectorContext) => DetectorCandidate[];

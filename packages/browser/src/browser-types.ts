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
}

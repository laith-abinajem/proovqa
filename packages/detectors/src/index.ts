import { contentDetector } from './content.js';
import { formsDetector } from './forms.js';
import { headersDetector } from './headers.js';
import { compromiseDetector, hygieneDetector } from './hygiene.js';
import { rtlDetector } from './rtl.js';
import { seoDetector } from './seo.js';
import type { Detector, DetectorCandidate, DetectorContext } from './types.js';

export * from './types.js';
export { amountsOf, moneyIn, type Amount, type ItemAmounts, type PageAmounts } from './values.js';
export { seoDetector, contentDetector, rtlDetector, formsDetector, headersDetector, hygieneDetector, compromiseDetector };

/** Page-level HTML detectors (run on every page — the "light" set). */
export const PAGE_DETECTORS: Detector[] = [seoDetector, contentDetector, rtlDetector, formsDetector, hygieneDetector, compromiseDetector];

/** Site-level detectors (run once, on the start page — e.g. response headers). */
export const SITE_DETECTORS: Detector[] = [headersDetector];

/** All HTML/header-level (no-browser) detectors. */
export const HTML_DETECTORS: Detector[] = [...PAGE_DETECTORS, ...SITE_DETECTORS];

export function runHtmlDetectors(html: string, ctx: DetectorContext): DetectorCandidate[] {
  return HTML_DETECTORS.flatMap((d) => d(html, ctx));
}

export function runPageDetectors(html: string, ctx: DetectorContext): DetectorCandidate[] {
  return PAGE_DETECTORS.flatMap((d) => d(html, ctx));
}

export function runSiteDetectors(html: string, ctx: DetectorContext): DetectorCandidate[] {
  return SITE_DETECTORS.flatMap((d) => d(html, ctx));
}

import { contentDetector } from './content.js';
import { formsDetector } from './forms.js';
import { headersDetector } from './headers.js';
import { rtlDetector } from './rtl.js';
import { seoDetector } from './seo.js';
import type { Detector, DetectorCandidate, DetectorContext } from './types.js';

export * from './types.js';
export { seoDetector, contentDetector, rtlDetector, formsDetector, headersDetector };

/** All HTML/header-level (no-browser) detectors. Browser-only detectors (axe, Lighthouse,
 *  responsive, design-consistency) are added in @proov/browser when Playwright is wired. */
export const HTML_DETECTORS: Detector[] = [
  seoDetector,
  contentDetector,
  rtlDetector,
  formsDetector,
  headersDetector,
];

export function runHtmlDetectors(html: string, ctx: DetectorContext): DetectorCandidate[] {
  return HTML_DETECTORS.flatMap((d) => d(html, ctx));
}

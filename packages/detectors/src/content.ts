import { parse } from 'node-html-parser';
import type { Detector } from './types.js';

// Placeholder / garbage text left in production. Image oracle (hurts the brand), not a hard bug.
const PLACEHOLDER = [
  /lorem ipsum/i,
  /\bundefined\b/,
  /\bNaN\b/,
  /\[object Object\]/,
  /\{\{\s*[\w.]+\s*\}\}/, // unrendered template var {{ price }}
  /\bnull\b(?!able)/,
];

export const contentDetector: Detector = (html) => {
  const root = parse(html);
  // strip script/style so we only look at visible-ish text
  root.querySelectorAll('script,style').forEach((n) => n.remove());
  const text = root.text;
  const out = [];
  for (const re of PLACEHOLDER) {
    const m = text.match(re);
    if (m) {
      out.push({
        detector: 'content',
        ruleId: 'content-placeholder',
        category: 'content' as const,
        severity: 'S4' as const,
        oracle: 'image' as const,
        deterministic: true,
        title: `Placeholder/garbage text in production: "${m[0]}"`,
        locator: 'body',
        detail: m[0],
      });
      break; // one is enough to flag the page
    }
  }
  return out;
};

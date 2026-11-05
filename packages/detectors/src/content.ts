import { parse } from 'node-html-parser';
import { wordsOf } from './text.js';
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

// What a page prints when its code lost a value. Only in a short leaf element, where a value belongs:
// a sentence about JavaScript's "undefined" stays the weak finding above.
const BROKEN_VALUE = /(?<![\w-])(undefined|NaN|\[object Object\])(?![\w-])|\{\{\s*[\w.]+\s*\}\}/;
const MAX_VALUE_TEXT = 60;

export const contentDetector: Detector = (html) => {
  const root = parse(html);
  // Only visible text, and not code samples, which may show these words on purpose.
  root.querySelectorAll('script,style,noscript,template,code,pre,kbd,samp,var').forEach((n) => n.remove());
  const out = [];
  const broken = root.querySelectorAll('*').find((el) => {
    if (el.childNodes.some((c) => c.nodeType === 1)) return false;
    const shown = el.text.trim();
    return shown.length <= MAX_VALUE_TEXT && BROKEN_VALUE.test(shown);
  });
  if (broken) {
    const shown = broken.text.replace(/\s+/g, ' ').trim();
    out.push({
      detector: 'content',
      ruleId: 'content-broken-value',
      category: 'functional' as const,
      severity: 'S2' as const,
      oracle: 'product' as const,
      deterministic: true,
      title: `A page shows "${BROKEN_VALUE.exec(shown)![0]}" where a value belongs`,
      locator: broken.tagName.toLowerCase(),
      detail: shown,
    });
    return out;
  }
  const text = wordsOf(root);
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

import { parse } from 'node-html-parser';
import { wordsOf } from './text.js';
import type { Detector } from './types.js';

// Placeholder / garbage text left in production. Image oracle (hurts the brand), not a hard bug.
// "null", "undefined" and "NaN" in a sentence are as often plain words of a page about code ("null list elements are
// rejected"), so there they only ask a person to look; filler text and an unrendered template are never meant.
const PLACEHOLDER: { re: RegExp; word?: true }[] = [
  { re: /lorem ipsum/i },
  { re: /\bundefined\b/, word: true },
  { re: /\bNaN\b/, word: true },
  { re: /\[object Object\]/ },
  { re: /\{\{\s*[\w.]+\s*\}\}/ },
  { re: /\bnull\b(?!able)/, word: true },
];

// What a page prints when its code lost a value: alone in a short leaf element, or beside a label ("Total: NaN SAR",
// "Welcome back, null!"), never inside a sentence ("Returns null when the list is empty").
const BROKEN_VALUE = /(?<![\w-])(undefined|null|NaN|\[object Object\])(?![\w-])|\{\{\s*[\w.]+\s*\}\}/;
const MAX_VALUE_TEXT = 60;
const MAX_WORDS_BESIDE = 2;

export const contentDetector: Detector = (html, ctx) => {
  const root = parse(html);
  // Only visible text, and not code samples or a text box's own text, which may show these words on purpose.
  root.querySelectorAll('script,style,noscript,template,code,pre,kbd,samp,var,textarea').forEach((n) => n.remove());
  const visible = ctx.shownText?.toLowerCase();
  const seen = (s: string) => visible === undefined || visible.includes(s.replace(/\s+/g, ' ').trim().toLowerCase());
  const out = [];
  const broken = root.querySelectorAll('*').find((el) => {
    if (el.childNodes.some((c) => c.nodeType === 1)) return false;
    const leaf = el.text.trim();
    const m = leaf.length <= MAX_VALUE_TEXT ? BROKEN_VALUE.exec(leaf) : null;
    return !!m && seen(leaf) && (leaf.slice(0, m.index) + ' ' + leaf.slice(m.index + m[0].length)).split(/\s+/).filter((w) => /\p{L}/u.test(w)).length <= MAX_WORDS_BESIDE;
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
  for (const { re, word } of PLACEHOLDER) {
    const m = text.match(re);
    if (m && seen(m[0])) {
      out.push({
        detector: 'content',
        ruleId: 'content-placeholder',
        category: 'content' as const,
        severity: 'S4' as const,
        oracle: 'image' as const,
        deterministic: true,
        ...(word ? { needsReview: true } : {}),
        title: `Placeholder/garbage text in production: "${m[0]}"`,
        locator: 'body',
        detail: m[0],
      });
      break; // one is enough to flag the page
    }
  }
  return out;
};

import { parse, type HTMLElement } from 'node-html-parser';
import type { Detector } from './types.js';

const ARABIC = /[؀-ۿ]/;
// A Latin/ASCII-digit run of 7+ chars (phones, emails, SKUs) that would need bidi isolation.
const LATIN_RUN = /[A-Za-z0-9][A-Za-z0-9@._+-]{6,}/;

// RTL / Arabic detector (HTML + text level). Only runs for Arabic pages. Standards oracle.
export const rtlDetector: Detector = (html, ctx) => {
  if (!ctx.locale.startsWith('ar')) return [];
  const root = parse(html);
  const out = [];

  // 1. <html dir="rtl"> (or a block-level dir) must be present on an Arabic page.
  const htmlEl = root.querySelector('html');
  const dir = htmlEl?.getAttribute('dir');
  if (dir !== 'rtl') {
    out.push({
      detector: 'rtl',
      ruleId: 'rtl-dir-missing',
      category: 'rtl-i18n' as const,
      severity: 'S3' as const,
      oracle: 'standards' as const,
      deterministic: true,
      title: 'Arabic page has no dir="rtl" on <html>',
      locator: 'html[dir]',
    });
  }

  // 2. A Latin/number run inside Arabic text that is not bidi-isolated.
  const isIsolated = (el: HTMLElement | null): boolean => {
    let cur: HTMLElement | null = el;
    while (cur) {
      const tag = cur.rawTagName?.toLowerCase();
      if (tag === 'bdi') return true;
      const d = cur.getAttribute?.('dir');
      if (d === 'ltr' || d === 'auto') return true;
      cur = cur.parentNode as HTMLElement | null;
    }
    return false;
  };

  for (const el of root.querySelectorAll('p,span,div,li,td,h1,h2,h3,label,a')) {
    const direct = el.childNodes
      .filter((n) => n.nodeType === 3) // text nodes
      .map((n) => n.rawText)
      .join('');
    if (ARABIC.test(direct) && LATIN_RUN.test(direct) && !isIsolated(el)) {
      out.push({
        detector: 'rtl',
        ruleId: 'bidi-unisolated-run',
        category: 'rtl-i18n' as const,
        severity: 'S3' as const,
        oracle: 'standards' as const,
        deterministic: true,
        title: 'Latin/number run inside Arabic text is not bidi-isolated',
        locator: el.rawTagName?.toLowerCase() ?? 'element',
        detail: (direct.match(LATIN_RUN) ?? [''])[0],
      });
    }
  }

  return out;
};

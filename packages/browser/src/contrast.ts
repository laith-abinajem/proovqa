// Text contrast for non-Latin scripts (Arabic, Hebrew, Persian, CJK, …).
// axe-core marks color-contrast "inapplicable" for text with no Latin characters, so Arabic
// text is never checked by the standard engine (verified: #bbb on white fails for English,
// is skipped for Arabic). This check fills that gap with the WCAG 2.x formula:
//   ratio >= 4.5 (normal text) or >= 3 (large: >= 24px, or >= 18.66px and bold).
// Elements over background images/gradients are skipped (can't be judged reliably).

import type { Page } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';

interface Hit {
  selector: string;
  ratio: number;
  fg: string;
  bg: string;
  text: string;
  large: boolean;
}

const findLowContrast = inPage((maxHits: number): Hit[] => {
  const NON_LATIN = /[֐-׿؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿぀-ヿ一-鿿가-힯Ѐ-ӿ]/;
  const LATIN = /[A-Za-z]/;
  const parse = (c: string): [number, number, number, number] | null => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1]!.split(/[ ,/]+/).filter(Boolean).map(Number);
    return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, p[3] === undefined ? 1 : p[3]];
  };
  const lum = ([r, g, b]: number[]) => {
    const f = (v: number) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
  };
  const blend = (top: number[], bottom: number[]) => {
    const a = top[3]!;
    return [0, 1, 2].map((i) => top[i]! * a + bottom[i]! * (1 - a)).concat(1);
  };
  const bgOf = (el: Element): number[] | null => {
    let layers: number[][] = [];
    let cur: Element | null = el;
    while (cur) {
      const cs = getComputedStyle(cur);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null; // image/gradient: skip
      const c = parse(cs.backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] >= 1) break;
      }
      cur = cur.parentElement;
    }
    let base = [255, 255, 255, 1]; // canvas default
    for (const l of layers.reverse()) base = blend(l, base);
    return base;
  };
  const path = (el: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = el;
    while (cur && parts.length < 5 && cur.tagName !== 'HTML') {
      if (cur.id && /^[A-Za-z][\w-]*$/.test(cur.id)) {
        parts.unshift('#' + cur.id);
        break;
      }
      const tag = cur.tagName.toLowerCase();
      const parent: Element | null = cur.parentElement;
      const same = parent ? Array.from(parent.children).filter((c) => c.tagName === cur!.tagName) : [];
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
      cur = parent;
    }
    return parts.join(' > ');
  };

  const out: { selector: string; ratio: number; fg: string; bg: string; text: string; large: boolean }[] = [];
  const seen = new Set<Element>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  // Time budget inside the page: huge pages are sampled, never allowed to stall the scan.
  const stopAt = performance.now() + 4000;
  let node: Node | null;
  while ((node = walker.nextNode()) && out.length < maxHits && performance.now() < stopAt) {
    const text = (node.textContent ?? '').trim();
    if (text.length < 2 || !NON_LATIN.test(text) || LATIN.test(text)) continue; // Latin text is axe's job
    const el = node.parentElement;
    if (!el || seen.has(el)) continue;
    seen.add(el);
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || !el.checkVisibility() || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
    const fgRaw = parse(cs.color);
    const bg = bgOf(el);
    if (!fgRaw || !bg) continue;
    const fg = blend(fgRaw, bg);
    const L1 = lum(fg);
    const L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(cs.fontSize);
    const bold = Number(cs.fontWeight) >= 700;
    const large = size >= 24 || (size >= 18.66 && bold);
    if (ratio < (large ? 3 : 4.5)) {
      out.push({ selector: path(el), ratio: Math.round(ratio * 100) / 100, fg: cs.color, bg: `rgb(${bg.slice(0, 3).map(Math.round).join(', ')})`, text: text.slice(0, 60), large });
    }
  }
  return out;
});

export async function checkNonLatinContrast(page: Page, max = 15): Promise<DetectorCandidate[]> {
  const hits = await page.evaluate(findLowContrast, max);

  return hits.map((h) => ({
    detector: 'contrast',
    ruleId: 'a11y-contrast-non-latin',
    category: 'accessibility' as const,
    severity: 'S3' as const,
    oracle: 'standards' as const,
    deterministic: true,
    title: `Low text contrast on non-Latin (e.g. Arabic) text: ${h.ratio}:1 (needs ${h.large ? '3' : '4.5'}:1)`,
    locator: h.selector,
    detail: `"${h.text}" — text ${h.fg} on ${h.bg}. Standard tools (axe-core) skip contrast on text without Latin letters; Proov checks it with the WCAG formula.`,
  }));
}

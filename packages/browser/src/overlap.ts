// Text drawn over other text (run by the responsive check, at one screen size per device group):
// two pieces of visible text whose boxes cover each other, so neither can be read — the common
// "title overlaps the menu", "label under the price" layout bug in the public trackers Proov
// learned from (docs/research/public-issues). Text the site clips, hides for screen readers, or
// covers with something opaque (a sticky header, a cookie bar, a dropdown) is not counted: only
// text a visitor sees drawn on text. AI-free, deterministic for a given screen size.

import { inPage } from './in-page.js';

export interface Overlap {
  a: string;
  b: string;
  /** Where they meet, in page pixels. */
  x: number;
  y: number;
}

/** Up to `max` pairs of visible text that overlap at the current screen size. */
export const findTextOverlaps = inPage((max: number): Overlap[] => {
  type Box = { x1: number; y1: number; x2: number; y2: number };
  type Piece = { el: Element; text: string; boxes: Box[] };
  const LIMIT = 800;
  const CELL = 120;

  const style = (el: Element) => getComputedStyle(el);
  const painted = (el: Element) => {
    const st = style(el);
    const bg = st.backgroundColor;
    const alpha = bg.startsWith('rgba') ? Number(bg.slice(bg.lastIndexOf(',') + 1, -1)) : bg === 'transparent' ? 0 : 1;
    return alpha > 0.5 || st.backgroundImage !== 'none';
  };
  // Fixed and sticky things (headers, chat buttons, cookie bars) cover the page on purpose.
  const floating = (el: Element) => {
    for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
      const p = style(e).position;
      if (p === 'fixed' || p === 'sticky') return true;
    }
    return false;
  };
  // The part of a box its clipping ancestors let show; null when none of it shows.
  const clipped = (el: Element, b: Box): Box | null => {
    let out = { ...b };
    for (let e: Element | null = el; e && e !== document.documentElement; e = e.parentElement) {
      const st = style(e);
      if (st.overflowX === 'visible' && st.overflowY === 'visible' && st.clipPath === 'none') continue;
      const r = e.getBoundingClientRect();
      out = { x1: Math.max(out.x1, r.left), y1: Math.max(out.y1, r.top), x2: Math.min(out.x2, r.right), y2: Math.min(out.y2, r.bottom) };
      if (out.x2 - out.x1 < 2 || out.y2 - out.y1 < 2) return null;
    }
    return out;
  };

  const startX = scrollX;
  const startY = scrollY;
  const pieces: Piece[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n && pieces.length < LIMIT; n = walker.nextNode()) {
    const text = (n.textContent ?? '').trim().replace(/\s+/g, ' ');
    const el = n.parentElement;
    if (!el || text.length < 3 || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(el.tagName) || el.closest('[aria-hidden="true"], svg')) continue;
    const st = style(el);
    // checkVisibility also sees text the browser lays out but does not draw, such as a closed <details>' content.
    if (!el.checkVisibility() || st.visibility !== 'visible' || Number(st.opacity) < 0.1 || st.color === 'transparent' || floating(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const boxes: Box[] = [];
    for (const r of Array.from(range.getClientRects())) {
      if (r.width < 3 || r.height < 6) continue;
      const shown = clipped(el, { x1: r.left, y1: r.top, x2: r.right, y2: r.bottom });
      if (shown) boxes.push(shown);
    }
    if (boxes.length) pieces.push({ el, text: text.slice(0, 60), boxes });
  }

  // Pieces sharing a grid cell are compared; each pair once.
  const grid = new Map<string, number[]>();
  pieces.forEach((p, i) => {
    for (const b of p.boxes) {
      for (let gx = Math.floor(b.x1 / CELL); gx <= Math.floor(b.x2 / CELL); gx++) {
        for (let gy = Math.floor(b.y1 / CELL); gy <= Math.floor(b.y2 / CELL); gy++) {
          const k = `${gx}:${gy}`;
          const list = grid.get(k) ?? [];
          if (list[list.length - 1] !== i) list.push(i);
          grid.set(k, list);
        }
      }
    }
  });
  const seen = new Set<string>();
  const out: Overlap[] = [];
  for (const list of grid.values()) {
    for (let i = 0; i < list.length && out.length < max; i++) {
      for (let j = i + 1; j < list.length && out.length < max; j++) {
        const pair = `${list[i]}:${list[j]}`;
        if (seen.has(pair)) continue;
        seen.add(pair);
        const A = pieces[list[i]!]!;
        const B = pieces[list[j]!]!;
        if (A.el === B.el) continue;
        for (const a of A.boxes) {
          const hit = B.boxes.find((b) => {
            const w = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
            const h = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
            if (w <= 0 || h <= 0) return false;
            const smaller = Math.min((a.x2 - a.x1) * (a.y2 - a.y1), (b.x2 - b.x1) * (b.y2 - b.y1));
            // Lines that touch (tight line-height, descenders) are not overlap: a third of the smaller one.
            return w * h > smaller / 3;
          });
          if (!hit) continue;
          // Boxes were measured at the first scroll position; page coordinates stay put.
          const px = (Math.max(a.x1, hit.x1) + Math.min(a.x2, hit.x2)) / 2 + startX;
          const py = (Math.max(a.y1, hit.y1) + Math.min(a.y2, hit.y2)) / 2 + startY;
          // A background between the two (a chip, a dropdown, the popup the upper text sits in) covers the lower text:
          // that is not text drawn over text. elementFromPoint sees only the window, so the point is brought into it.
          if (py - scrollY < 0 || py - scrollY >= innerHeight || px - scrollX < 0 || px - scrollX >= innerWidth) scrollTo(Math.max(0, px - innerWidth / 2), Math.max(0, py - innerHeight / 2));
          const top = document.elementFromPoint(px - scrollX, py - scrollY);
          const inA = !!top && A.el.contains(top);
          const inB = !!top && B.el.contains(top);
          // When one text's element holds the other's (a badge inside its line), the inner one is on top.
          const lower = inA && inB ? (A.el.contains(B.el) ? A : B) : inA ? B : inB ? A : null;
          let covered = !top;
          for (let e: Element | null = top; e && !covered; e = e.parentElement) {
            if (lower && e.contains(lower.el)) break;
            if (painted(e)) covered = true;
            if (!lower && (e.contains(A.el) || e.contains(B.el))) break;
          }
          if (!covered) out.push({ a: A.text, b: B.text, x: Math.round(px), y: Math.round(py) });
          break;
        }
      }
    }
  }
  scrollTo(startX, startY);
  return out;
});

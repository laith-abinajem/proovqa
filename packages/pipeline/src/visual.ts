// Visual change between two scans of the same page: the share of pixels that differ between the
// previous and the current screenshot at the same screen size, and a picture that marks them.
// It is information, not a finding — a page may change on purpose — so it is shown next to the
// page ("looks 18% different since the last scan") for a person to judge.

import jpeg from 'jpeg-js';
import pixelmatch from 'pixelmatch';

export interface ShotComparison {
  /** Share of pixels that changed, in percent with one decimal. */
  changedPercent: number;
  /** The current screenshot with every changed pixel marked in red (JPEG). */
  diff: Uint8Array;
}

/** Compare two JPEG screenshots; null when their sizes differ (they cannot be compared). */
export function compareShots(before: Uint8Array, after: Uint8Array): ShotComparison | null {
  const a = jpeg.decode(before, { useTArray: true, formatAsRGBA: true });
  const b = jpeg.decode(after, { useTArray: true, formatAsRGBA: true });
  if (a.width !== b.width || a.height !== b.height) return null;
  const out = new Uint8Array(a.width * a.height * 4);
  // threshold: how different a pixel must be to count (0..1); anti-aliasing is ignored, so
  // re-rendered text edges and JPEG noise do not show up as change.
  const changed = pixelmatch(a.data, b.data, out, a.width, a.height, { threshold: 0.12, alpha: 0.25, diffColor: [255, 48, 48] });
  return {
    changedPercent: Math.round((changed / (a.width * a.height)) * 1000) / 10,
    diff: jpeg.encode({ data: out, width: a.width, height: a.height }, 70).data,
  };
}

// ---------------------------------------------------------------------------------------------
// The same page in two browser engines (Chrome and Safari's engine or Firefox, same screen size).
// Pixels never match between engines: fonts are drawn differently, a line wraps elsewhere and
// moves what is below it, Firefox draws a scroll bar Chrome does not. So the pictures are compared
// in 16 px blocks — each by its average colour and its texture (how much it varies: text, an
// image, a flat colour) — and a block counts as different only when nothing near the same place
// in the other picture (48 px above or below, 16 px to the side) looks like it. Only blocks with
// something on them count (the page's empty background does not), so a mostly white page does not
// look alike by its emptiness. Tuned on real pages (2026-11-01): Chrome against Firefox on eight
// sites, 0–9 %; the same pages with a side bar removed, a header hidden and styles dropped, a main
// column pushed down, 30–93 %.

export interface LayoutComparison {
  /** Share of what is on the page that has no counterpart in the other picture, in percent. */
  differentPercent: number;
  /** The other engine's picture with what differs from Chrome's marked in red (JPEG). */
  diff: Uint8Array;
}

const BLOCK = 16;
/** How far a block may have moved and still count as the same, in blocks (48 px vertically, 16 px across). */
const REACH = { y: 3, x: 1 };
/** Two blocks look alike when each average colour channel is within this, and their texture too. */
const ALIKE = { colour: 24, texture: 12 };

interface Grid {
  w: number;
  h: number;
  /** Average red, green, blue and the spread of brightness, per block. */
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  t: Float32Array;
}

function grid(img: { data: Uint8Array; width: number; height: number }): Grid {
  const w = Math.floor(img.width / BLOCK);
  const h = Math.floor(img.height / BLOCK);
  const r = new Float32Array(w * h);
  const g = new Float32Array(w * h);
  const b = new Float32Array(w * h);
  const t = new Float32Array(w * h);
  const n = BLOCK * BLOCK;
  for (let by = 0; by < h; by++) {
    for (let bx = 0; bx < w; bx++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sl = 0;
      let sl2 = 0;
      for (let y = by * BLOCK; y < (by + 1) * BLOCK; y++) {
        for (let x = bx * BLOCK; x < (bx + 1) * BLOCK; x++) {
          const i = (y * img.width + x) * 4;
          const R = img.data[i]!;
          const G = img.data[i + 1]!;
          const B = img.data[i + 2]!;
          sr += R;
          sg += G;
          sb += B;
          const l = 0.299 * R + 0.587 * G + 0.114 * B;
          sl += l;
          sl2 += l * l;
        }
      }
      const k = by * w + bx;
      r[k] = sr / n;
      g[k] = sg / n;
      b[k] = sb / n;
      t[k] = Math.sqrt(Math.max(0, sl2 / n - (sl / n) ** 2));
    }
  }
  return { w, h, r, g, b, t };
}

/** The page's background: the most common flat block colour. */
function background(a: Grid): [number, number, number] {
  const seen = new Map<string, number>();
  for (let k = 0; k < a.r.length; k++) {
    if (a.t[k]! >= 4) continue;
    const key = `${Math.round(a.r[k]! / 8)},${Math.round(a.g[k]! / 8)},${Math.round(a.b[k]! / 8)}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const top = [...seen].sort((x, y) => y[1] - x[1])[0]?.[0] ?? '32,32,32';
  return top.split(',').map((v) => Number(v) * 8) as [number, number, number];
}

/** Compare Chrome's picture of a page with another engine's at the same size; null when the
 *  sizes differ. */
export function compareLayouts(chrome: Uint8Array, other: Uint8Array): LayoutComparison | null {
  const a = jpeg.decode(chrome, { useTArray: true, formatAsRGBA: true });
  const b = jpeg.decode(other, { useTArray: true, formatAsRGBA: true });
  if (a.width !== b.width || a.height !== b.height) return null;
  const A = grid(a);
  const B = grid(b);
  const bg = background(A);
  const hasSomething = (G: Grid, k: number) => G.t[k]! > 6 || Math.abs(G.r[k]! - bg[0]) + Math.abs(G.g[k]! - bg[1]) + Math.abs(G.b[k]! - bg[2]) > 36;
  const alike = (X: Grid, i: number, Y: Grid, j: number) =>
    Math.abs(X.r[i]! - Y.r[j]!) <= ALIKE.colour &&
    Math.abs(X.g[i]! - Y.g[j]!) <= ALIKE.colour &&
    Math.abs(X.b[i]! - Y.b[j]!) <= ALIKE.colour &&
    Math.abs(X.t[i]! - Y.t[j]!) <= ALIKE.texture;
  /** Blocks of X with nothing like them near the same place in Y. */
  const unmatched = (X: Grid, Y: Grid): boolean[] => {
    const out = new Array<boolean>(X.w * X.h).fill(false);
    for (let y = 0; y < X.h; y++) {
      for (let x = 0; x < X.w; x++) {
        const i = y * X.w + x;
        let found = false;
        for (let dy = -REACH.y; dy <= REACH.y && !found; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= X.h) continue;
          for (let dx = -REACH.x; dx <= REACH.x && !found; dx++) {
            const xx = x + dx;
            if (xx >= 0 && xx < X.w) found = alike(X, i, Y, yy * X.w + xx);
          }
        }
        // Near the bottom edge, content may have moved below the picture: unknown, not different.
        out[i] = !found && y < X.h - REACH.y;
      }
    }
    return out;
  };
  // Different either way: in Chrome with nothing like it in the other engine, or the reverse.
  const goneThere = unmatched(A, B);
  const newThere = unmatched(B, A);
  let counted = 0;
  let different = 0;
  const marked = new Uint8Array(b.data);
  for (let k = 0; k < goneThere.length; k++) {
    if (!hasSomething(A, k) && !hasSomething(B, k)) continue;
    counted++;
    if (!goneThere[k] && !newThere[k]) continue;
    different++;
    const bx = (k % A.w) * BLOCK;
    const by = Math.floor(k / A.w) * BLOCK;
    for (let y = by; y < by + BLOCK; y++) {
      for (let x = bx; x < bx + BLOCK; x++) {
        const i = (y * b.width + x) * 4;
        marked[i] = Math.round(marked[i]! * 0.45 + 255 * 0.55);
        marked[i + 1] = Math.round(marked[i + 1]! * 0.45 + 48 * 0.55);
        marked[i + 2] = Math.round(marked[i + 2]! * 0.45 + 48 * 0.55);
      }
    }
  }
  return {
    differentPercent: counted ? Math.round((different / counted) * 1000) / 10 : 0,
    diff: jpeg.encode({ data: marked, width: b.width, height: b.height }, 70).data,
  };
}

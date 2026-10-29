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

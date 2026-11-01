import jpeg from 'jpeg-js';
import { describe, expect, it } from 'vitest';
import { ENGINE_LOOKS_DIFFERENT } from './scan.js';
import { compareLayouts } from './visual.js';

const W = 320;
const H = 480;
/** A page: white, a dark header, grey "text lines", and a coloured box at `boxY`. `shift` moves
 *  everything below the header down; `stripeOffset` draws the text lines' strokes 1 px apart. */
function page(o: { shift?: number; stripeOffset?: number; boxY?: number; boxColour?: [number, number, number]; blankFrom?: number } = {}): Uint8Array {
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let c: [number, number, number] = [255, 255, 255];
      const yy = y - (y >= 60 ? (o.shift ?? 0) : 0);
      if (y < 60) c = [20, 30, 60];
      else if (o.blankFrom !== undefined && y >= o.blankFrom) c = [255, 255, 255];
      else if (yy >= (o.boxY ?? 300) && yy < (o.boxY ?? 300) + 120 && x > 20 && x < 300) c = o.boxColour ?? [40, 160, 90];
      else if (yy % 24 < 12 && x > 20 && x < 280 && (x + (o.stripeOffset ?? 0)) % 3 === 0) c = [90, 90, 90];
      data.set([...c, 255], i);
    }
  }
  return jpeg.encode({ data, width: W, height: H }, 85).data;
}

describe('the same page in two browser engines', () => {
  it('the same picture is the same', () => {
    expect(compareLayouts(page(), page())!.differentPercent).toBe(0);
  });

  it('text drawn a pixel apart, and everything moved down by a wrapped line, still look the same', () => {
    expect(compareLayouts(page(), page({ stripeOffset: 1 }))!.differentPercent).toBeLessThan(2);
    expect(compareLayouts(page(), page({ shift: 48 }))!.differentPercent).toBeLessThan(3);
    // A shift that cuts these hard-striped "lines" mid-block changes how the blocks look; real text
    // does far less (Chrome against Firefox on real pages: 0–9 %). Still well under the line.
    expect(compareLayouts(page(), page({ shift: 24 }))!.differentPercent).toBeLessThan(ENGINE_LOOKS_DIFFERENT / 2);
  });

  it('a section missing, or laid out elsewhere, is what shows', () => {
    const missing = compareLayouts(page(), page({ blankFrom: 200 }))!;
    expect(missing.differentPercent).toBeGreaterThan(ENGINE_LOOKS_DIFFERENT);
    const moved = compareLayouts(page({ boxY: 120 }), page({ boxY: 340 }))!;
    expect(moved.differentPercent).toBeGreaterThan(10);
    expect(jpeg.decode(moved.diff).width).toBe(W);
  });

  it('pictures of different sizes are not compared', () => {
    const small = jpeg.encode({ data: new Uint8Array(10 * 10 * 4).fill(255), width: 10, height: 10 }, 80).data;
    expect(compareLayouts(page(), small)).toBeNull();
  });
});

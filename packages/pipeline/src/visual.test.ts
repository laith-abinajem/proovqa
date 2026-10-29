import jpeg from 'jpeg-js';
import { describe, expect, it } from 'vitest';
import { compareShots } from './visual.js';

/** A width×height JPEG: white, with the left `paintedShare` of it filled with a dark colour. */
function shot(width: number, height: number, paintedShare = 0): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const dark = x < width * paintedShare;
      data[i] = dark ? 20 : 255;
      data[i + 1] = dark ? 40 : 255;
      data[i + 2] = dark ? 90 : 255;
      data[i + 3] = 255;
    }
  }
  return jpeg.encode({ data, width, height }, 80).data;
}

describe('compareShots', () => {
  it('the same screenshot has not changed', () => {
    expect(compareShots(shot(200, 100), shot(200, 100))!.changedPercent).toBe(0);
  });

  it('measures how much of the page changed and marks it', () => {
    const r = compareShots(shot(200, 100), shot(200, 100, 0.5))!;
    expect(r.changedPercent).toBeGreaterThan(45);
    expect(r.changedPercent).toBeLessThan(55);
    const diff = jpeg.decode(r.diff, { useTArray: true });
    expect(diff.width).toBe(200);
    // a pixel in the changed half is marked red
    const i = (50 * 200 + 20) * 4;
    expect(diff.data[i]! > 200 && diff.data[i + 1]! < 120).toBe(true);
  });

  it('screenshots of different sizes are not compared', () => {
    expect(compareShots(shot(200, 100), shot(200, 120))).toBeNull();
  });
});

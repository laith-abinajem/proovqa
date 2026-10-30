import { describe, expect, it } from 'vitest';
import { readCapped, readCappedText } from './body.js';

/** A body that would never end: chunks for as long as anyone reads. */
const endless = () => {
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      pulled++;
      c.enqueue(new Uint8Array(64 * 1024).fill(65));
    },
  });
  return { res: new Response(stream), pulled: () => pulled };
};

describe('readCapped', () => {
  it('stops at the limit and lets the rest go: an endless answer cannot fill memory', async () => {
    const { res, pulled } = endless();
    const { bytes, cut } = await readCapped(res, 200_000);
    expect([bytes.length, cut]).toEqual([200_000, true]);
    expect(pulled()).toBeLessThan(10);
  });

  it('reads a small answer whole, as text', async () => {
    expect(await readCappedText(new Response('مرحبا hello'), 1000)).toEqual({ text: 'مرحبا hello', cut: false });
    expect(await readCappedText(new Response('abcdef'), 4)).toEqual({ text: 'abcd', cut: true });
    // A fetch-like stand-in with only text() (callers may pass their own fetch).
    expect(await readCappedText({ text: async () => 'abcdef' } as unknown as Response, 4)).toEqual({ text: 'abcd', cut: true });
  });
});

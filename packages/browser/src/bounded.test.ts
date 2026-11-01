import { describe, expect, it } from 'vitest';
import { bounded, TookTooLong } from './bounded.js';

describe('a time limit for browser work', () => {
  it('passes the result through, and a failure as it is', async () => {
    expect(await bounded(1000, 'x', async () => 42)).toBe(42);
    await expect(bounded(1000, 'x', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  });

  it('gives up on work that never ends, saying what it was, and a late failure of it is handled', async () => {
    let fail!: (e: Error) => void;
    const never = new Promise<number>((_, reject) => (fail = reject));
    const err = await bounded(50, 'opening a page', () => never).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TookTooLong);
    expect((err as Error).message).toBe('opening a page did not finish within 0 s');
    // The browser closes later and the stuck call rejects: nothing goes unhandled.
    fail(new Error('Target closed'));
    await new Promise((r) => setTimeout(r, 10));
  });
});

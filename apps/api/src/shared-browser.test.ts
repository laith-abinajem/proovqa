import { describe, expect, it } from 'vitest';
import { sharedBrowser } from './shared-browser.js';

describe('sharedBrowser', () => {
  it('launches once for requests at the same moment, and again after the browser died or failed to start', async () => {
    let launches = 0;
    let failNext = false;
    const shared = sharedBrowser(
      async () => {
        launches++;
        if (failNext) {
          failNext = false;
          throw new Error('could not start');
        }
        return { n: launches, alive: true };
      },
      (b) => b.alive,
    );
    const [a, b] = await Promise.all([shared.get(), shared.get()]);
    expect(a).toBe(b);
    expect(launches).toBe(1);
    a.alive = false; // it crashed
    const [c, d] = await Promise.all([shared.get(), shared.get()]);
    expect(c).toBe(d);
    expect(c.n).toBe(2);
    c.alive = false;
    failNext = true;
    await expect(shared.get()).rejects.toThrow('could not start');
    expect((await shared.get()).n).toBe(4); // a failed start is tried again on the next request
    expect((await shared.take())?.n).toBe(4);
    expect((await shared.get()).n).toBe(5); // taken: the next one is new
  });
});

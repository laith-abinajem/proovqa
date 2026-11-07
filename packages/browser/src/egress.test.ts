// Needs Chromium and Firefox: a page that may not reach private addresses sends everything through Proov's own way out.
import { describe, expect, it } from 'vitest';
import { BrowserSession, type Engine } from './session.js';

describe('the way out of the browser', () => {
  for (const engine of ['chromium', 'firefox'] as Engine[]) {
    it(`${engine}: goes through the proxy, which answers for a name it could not reach; a local-development page goes direct`, async () => {
      const session = new BrowserSession(engine);
      await session.open();
      try {
        const guarded = await session.newContext();
        const page = await guarded.newPage();
        expect((await page.goto('http://proov-egress-check.invalid/', { timeout: 20_000 }))?.status()).toBe(502);
        await guarded.close();
        const local = await session.newContext({ allowPrivate: true });
        await expect((await local.newPage()).goto('http://proov-egress-check.invalid/', { timeout: 20_000 })).rejects.toThrow();
        await local.close();
      } finally {
        await session.close();
      }
    }, 90_000);
  }
});

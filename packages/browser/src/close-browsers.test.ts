import { describe, expect, it } from 'vitest';
import { closeBrowsers, type BrowserSession } from './session.js';

const fake = (close: () => Promise<void>) => ({ engine: 'chromium', close }) as unknown as BrowserSession;

describe('closeBrowsers', () => {
  it('closes each browser within its time; one that hangs or fails is counted, never waited on for ever', async () => {
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...a: unknown[]) => void errors.push(a);
    try {
      const set = new Set([fake(async () => {}), fake(() => new Promise<void>(() => {})), fake(() => Promise.reject(new Error('gone')))]);
      const t0 = Date.now();
      expect(await closeBrowsers(set, 100)).toBe(2);
      expect(Date.now() - t0).toBeLessThan(2000);
      expect(String(errors[0])).toContain('gone');
    } finally {
      console.error = original;
    }
  });
});

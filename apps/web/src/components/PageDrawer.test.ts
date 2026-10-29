import { describe, expect, it } from 'vitest';
import type { Finding } from '../api.js';
import { asCurl, blockedBySafeMode } from './Evidence.js';
import { pagesOf } from './PageDrawer.js';

describe('pagesOf', () => {
  it('matches exact pages, not URL prefixes', () => {
    const f = {
      url: 'https://shop.com/a',
      steps: ['Open https://shop.com/a', 'All affected pages: https://shop.com/a , https://shop.com/b'],
    } as Finding;
    expect(pagesOf(f)).toContain('https://shop.com/b');
    expect(pagesOf(f)).not.toContain('https://shop.com/');
  });
});


describe('evidence helpers', () => {
  it("tells Proov's own safe-mode blocks apart from real failures", () => {
    expect(blockedBySafeMode({ status: 0, failure: 'net::ERR_BLOCKED_BY_CLIENT' })).toBe(true);
    expect(blockedBySafeMode({ status: 0, failure: 'net::ERR_CONNECTION_RESET' })).toBe(false);
    expect(blockedBySafeMode({ status: 404 })).toBe(false);
  });
  it('builds a shell-safe cURL command', () => {
    expect(asCurl({ url: "https://x.com/a?q=it's", method: 'POST' })).toBe("curl -i -X POST 'https://x.com/a?q=it'\\''s'");
  });
});

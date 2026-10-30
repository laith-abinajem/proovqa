import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { breachCount, deviceOf } from './auth.js';

describe('breachCount', () => {
  it('sends only the first five characters of the hash, and reads the count of the rest', async () => {
    const hash = createHash('sha1').update('password123').digest('hex').toUpperCase();
    const asked: string[] = [];
    const list = (async (url: string) => {
      asked.push(url);
      return new Response(`0018A45C4D1DEF81644B54AB7F969B88D65:0\r\n${hash.slice(5)}:2254650\r\n`);
    }) as unknown as typeof fetch;
    expect(await breachCount('password123', list)).toBe(2254650);
    expect(asked).toEqual([`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`]);
    expect(await breachCount('a long and unusual phrase', list)).toBe(0);
    // Unreachable: unknown, never a refusal.
    const down = (async () => Promise.reject(new Error('offline'))) as unknown as typeof fetch;
    expect(await breachCount('anything', down)).toBeNull();
  });
});

describe('deviceOf', () => {
  it('names the browser and system, Edge and Opera before Chrome, Chrome before Safari', () => {
    expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36 Edg/151.0.0.0')).toBe('Edge 151 on Windows');
    expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toBe('Safari 18 on iOS');
    expect(deviceOf(null)).toBe('an unknown browser');
    expect(deviceOf('curl/8.5.0')).toBe('curl/8.5.0');
  });
});

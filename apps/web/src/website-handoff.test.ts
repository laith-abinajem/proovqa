import { describe, expect, it } from 'vitest';
import { readHandoff } from './website-handoff.js';

describe("a visit from Proov's website", () => {
  it('brings the address to scan and the language, and leaves the rest of the query', () => {
    expect(readHandoff('?scan=+https%3A%2F%2Fshop.test%2F+&lang=ar&x=1')).toEqual({ scan: 'https://shop.test/', lang: 'ar', rest: '?x=1' });
  });

  it('ignores an empty address and a language the dashboard does not have', () => {
    expect(readHandoff('?scan=%20&lang=fr')).toEqual({ scan: null, lang: null, rest: '' });
    expect(readHandoff('')).toEqual({ scan: null, lang: null, rest: '' });
  });

  it('gives an address with no scheme https://, the way a visitor means it, a port included', () => {
    expect(readHandoff('?scan=mystore.com/shop').scan).toBe('https://mystore.com/shop');
    expect(readHandoff('?scan=shop.com:8080').scan).toBe('https://shop.com:8080');
    expect(readHandoff('?scan=http://mystore.com').scan).toBe('http://mystore.com');
  });

  it('drops an address longer than the API scans, rather than cutting it into another one', () => {
    const at = (n: number) => `https://a.test/${'x'.repeat(n - 'https://a.test/'.length)}`;
    expect(readHandoff(`?scan=${at(2000)}`).scan).toHaveLength(2000);
    expect(readHandoff(`?scan=${at(2001)}`).scan).toBeNull();
  });
});

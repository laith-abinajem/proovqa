import { describe, expect, it } from 'vitest';
import { guardRequest, isPrivateOrReservedHost, type GuardContext } from './network-guard.js';

const prod: GuardContext = {
  envType: 'production',
  allowedHosts: ['shop.example.com', 'checkout.moyasar.com'],
  permittedWritePatterns: ['/contact'],
  safeWritePatterns: ['/cart/add', '/search'],
};

const test: GuardContext = { ...prod, envType: 'test' };

describe('isPrivateOrReservedHost', () => {
  it('flags private, loopback, link-local and metadata addresses', () => {
    for (const h of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', 'localhost', '::1']) {
      expect(isPrivateOrReservedHost(h), h).toBe(true);
    }
  });
  it('allows public addresses', () => {
    for (const h of ['93.184.216.34', 'shop.example.com', '8.8.8.8']) {
      expect(isPrivateOrReservedHost(h), h).toBe(false);
    }
  });
});

describe('guardRequest — SSRF', () => {
  it('blocks the cloud metadata endpoint even if someone allowlists it', () => {
    const ctx = { ...prod, allowedHosts: ['169.254.169.254'] };
    expect(guardRequest({ method: 'GET', url: 'http://169.254.169.254/latest/meta-data' }, ctx).allow).toBe(false);
  });
  it('blocks hosts not on the allowlist', () => {
    expect(guardRequest({ method: 'GET', url: 'https://evil.com/' }, prod).allow).toBe(false);
  });
});

describe('guardRequest — default-deny writes on production', () => {
  it('allows reads on production', () => {
    expect(guardRequest({ method: 'GET', url: 'https://shop.example.com/products' }, prod).allow).toBe(true);
  });
  it('blocks an unpermitted POST on production (incl. icon-only / API-only buttons)', () => {
    const d = guardRequest({ method: 'POST', url: 'https://shop.example.com/orders' }, prod);
    expect(d.allow).toBe(false);
    expect(d.allow === false && d.reason).toBe('write-blocked-on-production');
  });
  it('blocks a GraphQL mutation on production, allows a GraphQL query', () => {
    expect(guardRequest({ method: 'POST', url: 'https://shop.example.com/graphql', graphqlOp: 'mutation' }, prod).allow).toBe(false);
    expect(guardRequest({ method: 'POST', url: 'https://shop.example.com/graphql', graphqlOp: 'query' }, prod).allow).toBe(true);
  });
  it('allows a permitted write (ticked contact form)', () => {
    expect(guardRequest({ method: 'POST', url: 'https://shop.example.com/contact' }, prod).allow).toBe(true);
  });
  it('allows a known-safe platform write (add to cart)', () => {
    expect(guardRequest({ method: 'POST', url: 'https://shop.example.com/cart/add' }, prod).allow).toBe(true);
  });
  it('allows writes on a test environment', () => {
    expect(guardRequest({ method: 'POST', url: 'https://shop.example.com/orders' }, test).allow).toBe(true);
  });
});

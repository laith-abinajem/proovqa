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
    for (const h of ['93.184.216.34', 'shop.example.com', '8.8.8.8', 'fdic.gov', 'fe-shop.test', '2606:4700::6810:84e5', '[2a00:1450:4001:80b::200e]']) {
      expect(isPrivateOrReservedHost(h), h).toBe(false);
    }
  });
  it('catches an inward address however it is written', () => {
    const inward = [
      '::ffff:7f00:1', '[::ffff:127.0.0.1]', '::ffff:a9fe:a9fe', '[::]', '0.0.0.0', 'fe90::1', 'febf::1', 'fd12:3456::1', 'fe80::1%eth0',
      '2130706433', '0x7f.1', '017700000001', '127.1', '198.18.0.1', '192.0.0.8', '203.0.113.5', '240.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', 'localhost.', '::7f00:1', '::ffff:0:7f00:1', '::127.0.0.1', '127。0。0。1', '１２７.0.0.1', '', 'bad host',
    ];
    for (const h of inward) expect(isPrivateOrReservedHost(h), h).toBe(true);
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

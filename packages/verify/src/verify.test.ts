import { describe, expect, it } from 'vitest';
import {
  allowedMethods,
  canActivelyTest,
  generateToken,
  isSharedPlatformHost,
  verificationCovers,
  type VerificationState,
} from './index.js';

describe('verification methods & scope', () => {
  it('generates a unique prefixed token', () => {
    expect(generateToken()).toMatch(/^proov-verify-[0-9a-f]{32}$/);
    expect(generateToken()).not.toBe(generateToken());
  });

  it('forces platform-app for shared platform hosts', () => {
    expect(isSharedPlatformHost('mystore.myshopify.com')).toBe(true);
    expect(isSharedPlatformHost('mystore.salla.sa')).toBe(true);
    expect(allowedMethods('mystore.myshopify.com')).toEqual(['platform-app', 'delegated']);
    expect(allowedMethods('shop.example.com')).toContain('dns');
  });

  it('apex verification covers subdomains; subdomain verification does not', () => {
    expect(verificationCovers('example.com', 'ar.example.com')).toBe(true);
    expect(verificationCovers('example.com', 'example.com')).toBe(true);
    expect(verificationCovers('shop.example.com', 'other.example.com')).toBe(false);
  });
});

describe('active-test gate', () => {
  const now = 1_000_000_000_000;
  const base: VerificationState = {
    host: 'shop.example.com',
    method: 'dns',
    verifiedAt: now - 1000,
    lastCheckedAt: now - 1000,
    httpsValidCert: true,
  };

  it('allows a fresh, verified, https host', () => {
    expect(canActivelyTest(base, { now, maxVerificationAgeMs: 3600_000 }).allowed).toBe(true);
  });

  it('blocks when not verified', () => {
    expect(canActivelyTest({ ...base, verifiedAt: null }, { now, maxVerificationAgeMs: 3600_000 }).reason).toBe(
      'not-verified',
    );
  });

  it('blocks without a valid HTTPS cert (stops DNS-pointed-at-victim abuse)', () => {
    expect(canActivelyTest({ ...base, httpsValidCert: false }, { now, maxVerificationAgeMs: 3600_000 }).reason).toBe(
      'https-cert-required',
    );
  });

  it('requires re-verification when the last check is stale', () => {
    expect(canActivelyTest({ ...base, lastCheckedAt: now - 10 * 3600_000 }, { now, maxVerificationAgeMs: 3600_000 }).reason).toBe(
      're-verification-required',
    );
  });

  it('blocks a method not allowed for a shared host (dns on myshopify)', () => {
    const s: VerificationState = { ...base, host: 'x.myshopify.com', method: 'dns' };
    expect(canActivelyTest(s, { now, maxVerificationAgeMs: 3600_000 }).reason).toBe('method-not-allowed-for-host');
  });
});

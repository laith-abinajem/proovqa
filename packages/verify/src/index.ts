// Domain ownership verification — the rules from 02-architecture § Ownership & consent.
// Pure logic: token generation, method selection, scope rules, and the gate that decides
// whether active testing is allowed. The actual DNS/HTTP lookups are injected (so this is
// testable without a network) and wired in the API/worker.

import { randomBytes } from 'node:crypto';

export type VerificationMethod = 'dns' | 'meta' | 'file' | 'platform-app' | 'delegated';

// Hosts where DNS/meta/file can never prove per-site ownership — platform app only.
const PUBLIC_SUFFIX_SHARED = [
  'github.io',
  'wordpress.com',
  'myshopify.com',
  'salla.sa',
  'zid.store',
  'wixsite.com',
  'web.app',
  'firebaseapp.com',
  'netlify.app',
  'vercel.app',
];

export function generateToken(): string {
  return 'proov-verify-' + randomBytes(16).toString('hex');
}

export function isSharedPlatformHost(host: string): boolean {
  const h = host.toLowerCase();
  return PUBLIC_SUFFIX_SHARED.some((s) => h === s || h.endsWith('.' + s));
}

/** Which verification methods are valid for a given host. */
export function allowedMethods(host: string): VerificationMethod[] {
  if (isSharedPlatformHost(host)) return ['platform-app', 'delegated'];
  return ['dns', 'meta', 'file', 'platform-app', 'delegated'];
}

/** Scope: verifying a host covers it and (for an apex) its subdomains. */
export function verificationCovers(verifiedHost: string, targetHost: string): boolean {
  const v = verifiedHost.toLowerCase();
  const t = targetHost.toLowerCase();
  if (v === t) return true;
  // apex (no subdomain beyond TLD+1) covers its subdomains
  const isApex = v.split('.').length === 2;
  return isApex && t.endsWith('.' + v);
}

export interface VerificationState {
  host: string;
  method: VerificationMethod;
  verifiedAt: number | null;
  lastCheckedAt: number | null;
  httpsValidCert: boolean;
}

export interface ActiveTestGate {
  allowed: boolean;
  reason?: string;
}

/**
 * The gate before any ACTIVE scan. Active testing requires:
 *  - a current verification (re-checked recently),
 *  - a method valid for the host,
 *  - HTTPS with a valid certificate for the verified host.
 */
export function canActivelyTest(
  state: VerificationState,
  opts: { now: number; maxVerificationAgeMs: number } = { now: Date.now(), maxVerificationAgeMs: 24 * 3600_000 },
): ActiveTestGate {
  if (!state.verifiedAt) return { allowed: false, reason: 'not-verified' };
  if (!allowedMethods(state.host).includes(state.method)) {
    return { allowed: false, reason: 'method-not-allowed-for-host' };
  }
  if (!state.httpsValidCert) return { allowed: false, reason: 'https-cert-required' };
  const checkedAt = state.lastCheckedAt ?? state.verifiedAt;
  if (opts.now - checkedAt > opts.maxVerificationAgeMs) {
    return { allowed: false, reason: 're-verification-required' };
  }
  return { allowed: true };
}

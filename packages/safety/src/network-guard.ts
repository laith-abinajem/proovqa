// Network guard — two jobs:
//  1. SSRF protection: never let the scanner reach private/reserved IPs or hosts outside
//     the project's allowlist (protects our own network and blocks abuse).
//  2. Default-deny writes on production: block first-party non-GET requests (and GraphQL
//     mutations) unless they belong to a ticked permission or a known-safe pattern.

import type { EnvironmentType } from '@proov/core';

export interface RequestInfo {
  method: string; // GET, POST, ... (upper or lower case)
  url: string;
  /** For GraphQL: 'query' | 'mutation' | 'subscription', detected from the body. */
  graphqlOp?: 'query' | 'mutation' | 'subscription';
}

export interface GuardContext {
  envType: EnvironmentType;
  /** Hosts the scanner may talk to (site + configured payment/auth providers). */
  allowedHosts: string[];
  /** Request path patterns the customer explicitly permitted to write (per form/action). */
  permittedWritePatterns: string[];
  /** Known-safe read-write patterns from a platform pack (search, add-to-cart, analytics). */
  safeWritePatterns: string[];
}

export type Decision =
  | { allow: true }
  | { allow: false; reason: string };

/** Methods that only read. */
export const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** RFC1918 + loopback + link-local + cloud metadata + reserved ranges. */
export function isPrivateOrReservedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, ''); // strip IPv6 brackets
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return true;

  // IPv4 (incl. hex/octal/decimal are normalised by URL parsing before we get here in prod;
  // here we handle the common dotted-quad form).
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10) return true;
    if (a === 127) return true; // loopback
    if (a === 0) return true;
    if (a === 169 && b === 254) return true; // link-local incl. 169.254.169.254 metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
  }
  // IPv6 loopback / unique-local / link-local.
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return true;
  return false;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function matchesAny(path: string, patterns: string[]): boolean {
  return patterns.some((p) => path.includes(p));
}

/** Decide whether a single request may be sent. */
export function guardRequest(req: RequestInfo, ctx: GuardContext): Decision {
  const host = hostOf(req.url);
  if (!host) return { allow: false, reason: 'unparseable-url' };

  // 1. SSRF: never reach private/reserved addresses.
  if (isPrivateOrReservedHost(host)) {
    return { allow: false, reason: 'private-or-reserved-host' };
  }

  // 2. Only project-allowed hosts.
  if (!ctx.allowedHosts.map((h) => h.toLowerCase()).includes(host.toLowerCase())) {
    return { allow: false, reason: 'host-not-allowlisted' };
  }

  // 3. Classify writes. GraphQL by operation type, everything else by HTTP method.
  const method = req.method.toUpperCase();
  const isWrite = req.graphqlOp ? req.graphqlOp === 'mutation' : !SAFE_METHODS.has(method);
  if (!isWrite) return { allow: true };

  // 4. Writes: test environments allow them; production is default-deny.
  if (ctx.envType === 'test') return { allow: true };

  const path = (() => {
    try {
      return new URL(req.url).pathname;
    } catch {
      return req.url;
    }
  })();

  if (matchesAny(path, ctx.permittedWritePatterns)) return { allow: true };
  if (matchesAny(path, ctx.safeWritePatterns)) return { allow: true };

  return { allow: false, reason: 'write-blocked-on-production' };
}

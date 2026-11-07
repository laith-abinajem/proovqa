// Network guard — two jobs:
//  1. SSRF protection: never let the scanner reach private/reserved IPs or hosts outside
//     the project's allowlist (protects our own network and blocks abuse).
//  2. Default-deny writes on production: block first-party non-GET requests (and GraphQL
//     mutations) unless they belong to a ticked permission or a known-safe pattern.

import { BlockList, isIP } from 'node:net';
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

// Never reached by a scan: private, loopback, link-local (cloud metadata), shared, documentation, benchmark, multicast
// and reserved ranges in both families, plus IPv6 forms that carry an IPv4 address inside (mapped, NAT64, 6to4, Teredo).
const BLOCKED = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) BLOCKED.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23], ['2001:db8::', 32], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) BLOCKED.addSubnet(net, bits, 'ipv6');

/** The eight 16-bit groups of an IPv6 address (a dotted IPv4 tail included), or null. */
function groupsOf(address: string): number[] | null {
  let s = address;
  const tail = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (tail) {
    const [a, b, c, d] = tail.slice(1).map(Number) as [number, number, number, number];
    s = `${s.slice(0, -tail[0].length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 ? (halves[1] ? halves[1].split(':') : []) : null;
  const parts = rest === null ? head : [...head, ...Array<string>(8 - head.length - rest.length).fill('0'), ...rest];
  return parts.length === 8 ? parts.map((x) => parseInt(x || '0', 16)) : null;
}

/** The IPv4 address an IPv6 one carries in its old "compatible" (::a.b.c.d) or "translated" (::ffff:0:a.b.c.d) forms;
 *  the block list itself reads the mapped form (::ffff:a.b.c.d). */
function carriedIPv4(address: string): string | null {
  const g = groupsOf(address);
  if (!g) return null;
  const compatible = g.slice(0, 6).every((x) => x === 0);
  const translated = g.slice(0, 4).every((x) => x === 0) && g[4] === 0xffff && g[5] === 0;
  return compatible || translated ? [g[6]! >> 8, g[6]! & 255, g[7]! >> 8, g[7]! & 255].join('.') : null;
}

/** True for a name that means this machine or its network, and for any address in a range a scan never reaches. An
 *  address written as one number, in hex, octal or wide digits is read as the browser reads it; one it cannot read is refused. */
export function isPrivateOrReservedHost(host: string): boolean {
  let h = host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return true;
  if (!h.includes(':')) h = URL.canParse(`http://${h}/`) ? new URL(`http://${h}/`).hostname : '';
  if (!h) return true;
  const address = h.replace(/%.*$/, '');
  const family = isIP(address);
  if (family === 4) return BLOCKED.check(address, 'ipv4');
  if (family !== 6) return false;
  const carried = carriedIPv4(address);
  return carried ? BLOCKED.check(carried, 'ipv4') : BLOCKED.check(address, 'ipv6');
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

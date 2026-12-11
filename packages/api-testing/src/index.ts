// API checks on what the page pass saw (rulebook § 12, the passive part). The site's own fetch /
// XHR calls become one inventory entry per endpoint — method + address template — with its
// statuses, speed and answer structure. Findings that need no extra request:
//   - an endpoint that answers slowly (p95 over 1 s for reads, 2 s for writes)
//   - an error answer that shows internals (stack trace, database error, server paths)
//   - secret fields in an answer (password hashes, private keys …) — names only, never values
//   - credentials in an address (query string)
//   - an answer whose structure changed since the last scan (removed fields, changed types)
// The inventory carries no security details: those only travel as findings, which are hidden
// from unverified requesters.

import type { ApiCall, DetectorCandidate } from '@proov/browser';

export { anotherAccountAt, apiCheckFrom, badInputCases, curlOf, GRAPHQL_SCHEMA_QUERY, graphqlEndpoint, graphqlOutline, graphqlSweep, MAX_API_CHECKS, runApiCheck, sweepChecks, writeRefusal, type ApiAnswer, type ApiCheck, type ApiCheckRun, type ApiCrash, type ApiMethod, type ApiOutcome, type ApiRequest, type ApiSend } from './active.js';
export { MAX_CALLS, runSpecChecks, shapeProblems, SPEC_PATHS, specOperations, type SpecCheckResult, type SpecOperation } from './openapi.js';

export interface ApiEndpoint {
  /** "GET example.com/api/orders/:id" */
  key: string;
  method: string;
  host: string;
  /** Path with ids replaced by :id. */
  path: string;
  /** Query parameter names, sorted. */
  query: string[];
  calls: number;
  statuses: Record<string, number>;
  p50: number | null;
  p95: number | null;
  /** Pages that called it (first 5) and the accounts it was seen with. */
  pages: string[];
  roles: string[];
  contentType: string;
  /** Answer structure, merged over every call: path → type ("a|b" when calls disagree). */
  shape: Record<string, string>;
  /** One concrete address seen (credentials redacted), for the curl line and replays. */
  sample: string;
  /** Some calls carried cookies (a logged-in or personal answer). */
  withCookies: boolean;
}

export interface SeenCall {
  page: string;
  role?: string;
  call: ApiCall;
}

export interface ApiFinding {
  candidate: DetectorCandidate;
  page: string;
  role?: string;
}

export const SLOW_MS = { read: 1000, write: 2000 };
const MAX_ENDPOINTS = 200;

/** A path with its ids replaced: numbers, UUIDs, long hex or random-looking tokens, dates. */
export function templatePath(path: string): string {
  return path
    .split('/')
    .map((seg) => {
      if (!seg) return seg;
      if (/^\d+$/.test(seg)) return ':id';
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return ':id';
      if (/^[0-9a-f]{12,}$/i.test(seg)) return ':id';
      if (/^\d{4}-\d{2}-\d{2}$/.test(seg)) return ':date';
      if (seg.length >= 16 && /\d/.test(seg) && /^[\w-]+$/.test(seg)) return ':id';
      return seg;
    })
    .join('/');
}

function parts(url: string): { host: string; path: string; query: string[] } | null {
  try {
    const u = new URL(url);
    return { host: u.host, path: templatePath(u.pathname), query: [...new Set(u.searchParams.keys())].sort() };
  } catch {
    return null;
  }
}

/** Percentile of sorted numbers (nearest rank). */
function pct(sorted: number[], p: number): number | null {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]!;
}

const isRead = (method: string) => ['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());

const curl = (e: ApiEndpoint) => `curl -X ${e.method} '${e.sample.replace(/'/g, "'\\''")}'${e.withCookies ? " -H 'Cookie: <your session cookie>'" : ''}`;

const sec = (s: number) => `${(s / 1000).toFixed(1)} s`;

/** Inventory + findings from every API call the scan saw. `previous` is the last scan's
 *  inventory of the same site (for structure changes). */
export function analyzeApi(seen: SeenCall[], previous: ApiEndpoint[] = []): { endpoints: ApiEndpoint[]; findings: ApiFinding[] } {
  const groups = new Map<string, { e: ApiEndpoint; ms: number[]; seen: SeenCall[]; okSample: boolean }>();
  for (const s of seen) {
    const p = parts(s.call.url);
    if (!p) continue;
    const method = s.call.method.toUpperCase();
    const key = `${method} ${p.host}${p.path}`;
    let g = groups.get(key);
    if (!g) {
      if (groups.size >= MAX_ENDPOINTS) continue;
      g = {
        e: { key, method, host: p.host, path: p.path, query: [], calls: 0, statuses: {}, p50: null, p95: null, pages: [], roles: [], contentType: s.call.contentType, shape: {}, sample: s.call.url, withCookies: false },
        ms: [],
        seen: [],
        okSample: s.call.status < 400,
      };
      groups.set(key, g);
    }
    const e = g.e;
    e.calls++;
    e.statuses[String(s.call.status)] = (e.statuses[String(s.call.status)] ?? 0) + 1;
    e.query = [...new Set([...e.query, ...p.query])].sort();
    if (e.pages.length < 5 && !e.pages.includes(s.page)) e.pages.push(s.page);
    if (s.role && !e.roles.includes(s.role)) e.roles.push(s.role);
    e.withCookies ||= s.call.withCookies;
    if (s.call.ms !== null) g.ms.push(s.call.ms);
    // A successful answer is the better sample to show and replay.
    if (!g.okSample && s.call.status < 400) {
      e.sample = s.call.url;
      g.okSample = true;
    }
    // The structure is what the endpoint answers when it works: an error's body (a rate limit's "error") is not part of it,
    // or a later scan with no error would report that field gone.
    for (const [k, t] of Object.entries(s.call.status < 400 ? (s.call.shape ?? {}) : {})) {
      const had = e.shape[k];
      if (!had) e.shape[k] = t;
      else if (!had.split('|').includes(t)) e.shape[k] = `${had}|${t}`;
    }
    g.seen.push(s);
  }

  const endpoints: ApiEndpoint[] = [];
  const findings: ApiFinding[] = [];
  const prev = new Map(previous.map((e) => [e.key, e]));
  for (const { e, ms, seen: calls } of groups.values()) {
    ms.sort((a, b) => a - b);
    e.p50 = pct(ms, 0.5);
    e.p95 = pct(ms, 0.95);
    endpoints.push(e);
    const where = `${e.method} ${e.path}`;
    const first = calls[0]!;
    const at = { page: first.page, ...(first.role ? { role: first.role } : {}) };

    // Slow: the threshold is ours, so this is never a bug — one slow call is for review,
    // two or more are reported as an observation.
    const limit = isRead(e.method) ? SLOW_MS.read : SLOW_MS.write;
    const slow = ms.filter((m) => m > limit);
    if (e.p95 !== null && e.p95 > limit) {
      const slowest = calls.reduce((a, b) => ((b.call.ms ?? 0) > (a.call.ms ?? 0) ? b : a));
      findings.push({
        page: slowest.page,
        ...(slowest.role ? { role: slowest.role } : {}),
        candidate: {
          detector: 'api',
          ruleId: 'api-slow',
          category: 'performance',
          severity: e.p95 > limit * 3 ? 'S3' : 'S4',
          oracle: 'users-desires',
          deterministic: false,
          reproductions: slow.length,
          ...(slow.length >= 2 ? { observation: true } : { needsReview: true }),
          title: `Slow API endpoint: ${where}`,
          locator: e.key,
          detail: `${slow.length} of ${e.calls} call(s) took longer than ${sec(limit)} (median ${sec(e.p50 ?? 0)}, slowest ${sec(ms.at(-1) ?? 0)}). Pages waiting on it: ${e.pages.join(', ')}.\n${curl(e)}`,
        },
      });
    }

    const leak = calls.find((c) => c.call.stackTrace);
    if (leak) {
      findings.push({
        page: leak.page,
        ...(leak.role ? { role: leak.role } : {}),
        candidate: {
          detector: 'api',
          ruleId: 'api-error-details',
          category: 'security',
          severity: 'S3',
          oracle: 'standards',
          deterministic: true,
          title: `API error answer shows internal details: ${where}`,
          locator: e.key,
          detail: `An error answer (HTTP ${leak.call.status}) contains a ${leak.call.stackTrace}. Internals like these help an attacker map the server; show a plain message and log the details on the server.\n${curl(e)}`,
        },
      });
    }

    const secrets = [...new Set(calls.flatMap((c) => c.call.secretFields ?? []))];
    if (secrets.length) {
      const c = calls.find((x) => x.call.secretFields?.length)!;
      findings.push({
        page: c.page,
        ...(c.role ? { role: c.role } : {}),
        candidate: {
          detector: 'api',
          ruleId: 'api-secret-fields',
          category: 'security',
          severity: 'S2',
          oracle: 'standards',
          deterministic: true,
          title: `API answer includes secret fields: ${where}`,
          locator: e.key,
          detail: `The answer carries ${secrets.map((s) => `"${s}"`).join(', ')} with a value (values not recorded). The browser — and anyone who opens the developer tools — receives them; remove them from the answer.\n${curl(e)}`,
        },
      });
    }

    const creds = [...new Set(calls.flatMap((c) => c.call.credentialParams ?? []))];
    if (creds.length) {
      findings.push({
        ...at,
        candidate: {
          detector: 'api',
          ruleId: 'api-credential-in-url',
          category: 'security',
          severity: 'S3',
          oracle: 'standards',
          deterministic: true,
          title: `Credentials sent in an API address: ${where}`,
          locator: e.key,
          detail: `The address carries ${creds.map((s) => `"${s}"`).join(', ')} in its query (value redacted here). Addresses end up in server logs, browser history and proxies; send it in a header or the body.`,
        },
      });
    }

    const before = prev.get(e.key);
    const ok = Object.keys(e.statuses).some((s) => Number(s) < 400);
    if (before && ok && Object.keys(before.shape).length && Object.keys(e.shape).length) {
      // A field inside a list is only missed when the list had items this time.
      const listHadItems = (k: string) => !k.includes('[]') || k.slice(0, k.lastIndexOf('[]') + 2) in e.shape;
      const removed = Object.keys(before.shape).filter((k) => !(k in e.shape) && listHadItems(k));
      const changed = Object.keys(before.shape).filter((k) => k in e.shape && before.shape[k] !== e.shape[k] && !before.shape[k]!.includes('null') && !e.shape[k]!.includes('null'));
      if (removed.length || changed.length) {
        findings.push({
          ...at,
          candidate: {
            detector: 'api',
            ruleId: 'api-contract-changed',
            category: 'api',
            severity: 'S4',
            oracle: 'history',
            deterministic: true,
            needsReview: true,
            title: `API answer structure changed since the last scan: ${where}`,
            locator: e.key,
            detail: [
              removed.length ? `Fields gone: ${removed.slice(0, 15).join(', ')}${removed.length > 15 ? ` and ${removed.length - 15} more` : ''}.` : '',
              changed.length ? `Type changed: ${changed.slice(0, 10).map((k) => `${k} ${before.shape[k]} → ${e.shape[k]}`).join(', ')}.` : '',
              'If an app or integration reads these fields, it breaks; if the change was intended, mark this as not a bug.',
            ]
              .filter(Boolean)
              .join(' '),
          },
        });
      }
    }
  }
  endpoints.sort((a, b) => b.calls - a.calls || a.key.localeCompare(b.key));
  return { endpoints, findings };
}

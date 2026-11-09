// The site's own API calls seen while a page is open (fetch / XHR to the site's host and its
// subdomains): method, address, status, time, size and the structure of a JSON answer — field
// names and types, never values. Three passive warnings are noted on the way (rulebook § 12):
// an error answer that shows a stack trace or framework internals, secret fields in an answer,
// and credentials in an address. Nothing here sends a request; it only reads what the page did.

import type { Request } from 'playwright';
import { isOnSite } from '@proov/safety';

export interface ApiCall {
  method: string;
  /** The address, with credential values in the query replaced by "redacted". */
  url: string;
  status: number;
  /** Request duration in ms, when the browser reports it. */
  ms: number | null;
  contentType: string;
  bytes: number | null;
  /** JSON structure: path → type ("items[].price" → "number"). Secret fields left out. */
  shape?: Record<string, string>;
  /** The request carried cookies (a logged-in or personal answer). */
  withCookies: boolean;
  /** What an error answer gives away ("JavaScript stack trace", "database error" …). */
  stackTrace?: string;
  /** Names of secret fields with a value in the answer (password hashes, private keys …). */
  secretFields?: string[];
  /** Names of query parameters that carry a credential. */
  credentialParams?: string[];
}

const SECRET_FIELD = /^(password|passwd|pass_?hash|password_?hash|password_?digest|hashed_?password|salt|password_?salt|client_?secret|private_?key|otp_?secret|totp_?secret|mfa_?secret|card_?number|cvv|cvc|ssn)$/i;
const CREDENTIAL_PARAM = /^(access_?token|auth_?token|token|api_?key|apikey|session|session_?id|sid|jwt|password|pwd|secret)$/i;
const STACK: [RegExp, string][] = [
  [/Traceback \(most recent call last\)/, 'Python traceback'],
  [/\bat [\w$.<>[\] ]+ \([^)\n]*:\d+:\d+\)/, 'JavaScript stack trace'],
  [/\.php(:\d+| on line \d+)/, 'PHP error with file and line'],
  [/SQLSTATE\[|You have an error in your SQL syntax|PG::\w+Error|ORA-\d{5}/, 'database error'],
  [/\b(java|javax|org\.springframework|System)\.[\w.]*Exception\b/, 'Java / .NET exception'],
  [/ActiveRecord::\w+|ActionController::\w+/, 'Rails error'],
  [/[/\\]node_modules[/\\]/, 'server file paths'],
];
const MAX_SHAPE_KEYS = 150;
const MAX_JSON_BYTES = 1_000_000;

// Wider than the two lists above, which name what to report: hiding a field too many costs a review little.
const HIDDEN_FROM_REVIEW = /pass(word|wd|phrase|_?hash)|pwd|secret|token|credential|authorization|cookie|session|jwt|otp|salt|cvv|cvc|ssn|api[-_ ]?key|private[-_ ]?key|card[-_ ]?number/i;

/** An answer as an AI review may read it: JSON, with what fields named as secrets or credentials hold
 *  gone, also in a string that holds JSON, as an answer can carry fields no page shows. Anything else is
 *  null, as it cannot be sorted. */
export function answerForReview(text: string): string | null {
  const hide = (v: unknown): unknown => {
    if (typeof v === 'string') {
      if (!/^\s*[[{]/.test(v)) return v;
      return answerForReview(v) ?? v;
    }
    if (Array.isArray(v)) return v.map(hide);
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, HIDDEN_FROM_REVIEW.test(k) ? '[HIDDEN]' : hide(x)]));
  };
  try {
    return JSON.stringify(hide(JSON.parse(text)));
  } catch {
    return null;
  }
}

// A secret is a string or a number; text a person reads (a translation file's "Password", "Your password", "密码") is a label.
const holdsSecret = (v: unknown): boolean => (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v !== '' && !/\s/.test(v) && !/^(\p{Lu}\p{Ll}+|\p{Lo}[\p{Lo}\p{Lm}\p{M}]*)$/u.test(v));

/** The structure of a JSON value: every field path with its type, at most 4 levels deep.
 *  Arrays are read from their first item. Values are never kept. */
export function shapeOf(value: unknown, secrets: Set<string> = new Set()): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (v: unknown, path: string, depth: number) => {
    if (Object.keys(out).length >= MAX_SHAPE_KEYS) return;
    const type = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
    if (path) out[path] = type;
    if (depth >= 4) return;
    if (Array.isArray(v)) {
      if (v.length) walk(v[0], `${path}[]`, depth + 1);
    } else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (SECRET_FIELD.test(k) && (x === null || typeof x !== 'object')) {
          if (holdsSecret(x)) secrets.add(k);
          continue;
        }
        walk(x, path ? `${path}.${k}` : k, depth + 1);
      }
    }
  };
  walk(value, '', 0);
  return out;
}

/** Credential values in the query replaced by "redacted"; the names of those the site could send another way. */
export function redactUrl(url: string): { url: string; params: string[] } {
  try {
    const u = new URL(url);
    const found = [...new Set([...u.searchParams].filter(([k, v]) => CREDENTIAL_PARAM.test(k) && v.length >= 8).map(([k]) => k))];
    for (const k of found) u.searchParams.set(k, 'redacted');
    // Socket.IO's transport must send its session id in the address (socket.io/docs/v4/engine-io-protocol, Handshake).
    const engineIo = u.searchParams.has('EIO') && u.searchParams.has('transport');
    return { url: u.toString(), params: found.filter((k) => !(engineIo && k === 'sid')) };
  } catch {
    return { url, params: [] };
  }
}

/** What an error answer gives away, or undefined. */
export function stackTraceIn(text: string): string | undefined {
  return STACK.find(([re]) => re.test(text))?.[1];
}

/** One finished request as an API call — null when it is not the site's own fetch / XHR. */
export async function apiCallOf(r: Request, site: string): Promise<ApiCall | null> {
  if (!['xhr', 'fetch'].includes(r.resourceType()) || !isOnSite(r.url(), site)) return null;
  const res = await r.response();
  if (!res) return null;
  const headers = await res.allHeaders();
  const contentType = (headers['content-type'] ?? '').split(';')[0]!.trim();
  const status = res.status();
  const { url, params } = redactUrl(r.url());
  const sent = await r.allHeaders().catch((): Record<string, string> => ({}));
  const t = r.timing();
  const call: ApiCall = {
    method: r.method(),
    url: url.slice(0, 600),
    status,
    ms: t.responseEnd >= 0 ? Math.round(t.responseEnd) : null,
    contentType,
    bytes: headers['content-length'] ? Number(headers['content-length']) : null,
    withCookies: !!sent['cookie'],
    ...(params.length ? { credentialParams: params } : {}),
  };
  // Redirects and empty answers have no body to read.
  if (status < 200 || (status >= 300 && status < 400) || status === 204) return call;
  const body = await res.body().catch(() => null);
  if (!body) return call;
  call.bytes = body.length;
  const text = body.length <= MAX_JSON_BYTES ? body.toString('utf8') : '';
  if (status >= 400) {
    const leak = stackTraceIn(text.slice(0, 20_000));
    if (leak) call.stackTrace = leak;
  }
  if (/json/i.test(contentType) && text) {
    try {
      const secrets = new Set<string>();
      call.shape = shapeOf(JSON.parse(text), secrets);
      if (secrets.size) call.secretFields = [...secrets];
    } catch {
      // Not valid JSON despite its type: no structure to record.
    }
  }
  return call;
}

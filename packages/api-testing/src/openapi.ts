// The site's own API description (OpenAPI 3 / Swagger 2, JSON or YAML), held against what the API does.
// Proov looks for the description at the usual addresses on the site, then calls each documented
// GET that needs no value it cannot know — read-only, without any login, on the site's own
// address only, one call at a time, at most MAX_CALLS. Findings (the description is the oracle):
//   - an endpoint the description says needs a login answers data without one
//   - a documented read answers a server error, twice
//   - a documented read answers JSON whose structure is not the documented one (wrong type, a
//     required field missing)
// Verified owners only: these are requests a visitor's browser did not make.

import type { DetectorCandidate } from '@proov/browser';
import { parse as parseYaml } from 'yaml';
import { readCappedText } from '@proov/safety';

/** Where API descriptions usually live (Swagger UI, springdoc, FastAPI, NestJS, ASP.NET); JSON first. */
export const SPEC_PATHS = [
  '/openapi.json',
  '/swagger.json',
  '/v3/api-docs',
  '/api-docs',
  '/api/openapi.json',
  '/api/swagger.json',
  '/swagger/v1/swagger.json',
  '/api-docs.json',
  '/openapi.yaml',
  '/openapi.yml',
  '/swagger.yaml',
  '/swagger.yml',
  '/v3/api-docs.yaml',
  '/api/openapi.yaml',
  '/api/swagger.yaml',
];
export const MAX_CALLS = 25;
const TIMEOUT_MS = 15_000;
const MAX_BODY = 2_000_000;

type Json = Record<string, unknown>;

export interface SpecOperation {
  path: string;
  /** The address called (path values filled from the description's examples). */
  url: string;
  /** The description says this needs credentials (a non-empty security requirement). */
  secured: boolean;
  /** Documented answer schemas by status ("200", "2XX", "default"), $refs resolved on use. */
  responses: Record<string, unknown>;
}

export interface SpecCheckResult {
  /** Where the description was found; null when none was. */
  specUrl: string | null;
  /** Documented GET operations, and how many were called. */
  operations: number;
  checked: number;
  /** Of those, how many answered 2xx: what proves the API works. */
  answered: number;
  /** Operations not called, with why (a value Proov cannot know, another host, the cap). */
  skipped: { path: string; reason: string }[];
  /** The documented reads, filled from the description's examples, for a check signed in to call. */
  reads: { url: string; secured: boolean }[];
  candidates: DetectorCandidate[];
}

const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A JSON body that is an OpenAPI 3 or Swagger 2 description. */
export function isSpec(v: unknown): v is Json {
  return isObj(v) && isObj(v['paths']) && (typeof v['openapi'] === 'string' || v['swagger'] === '2.0');
}

/** "#/components/schemas/Order" → the schema; depth-limited (descriptions can loop). */
function resolve(spec: Json, s: unknown, depth = 0): unknown {
  if (!isObj(s) || typeof s['$ref'] !== 'string' || depth > 8) return s;
  const ref = s['$ref'];
  if (!ref.startsWith('#/')) return undefined;
  let cur: unknown = spec;
  for (const part of ref.slice(2).split('/')) cur = isObj(cur) ? cur[part.replace(/~1/g, '/').replace(/~0/g, '~')] : undefined;
  return resolve(spec, cur, depth + 1);
}

/** A value for a parameter from the description itself (example, default, first enum value). */
function exampleOf(spec: Json, p: Json): string | null {
  const schema = resolve(spec, p['schema']);
  const s = isObj(schema) ? schema : p; // Swagger 2 keeps type/enum/default on the parameter
  for (const v of [p['example'], s['example'], s['default'], Array.isArray(s['enum']) ? s['enum'][0] : undefined]) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
  }
  return null;
}

/** The documented GET operations of a description, with the address to call for each, or why not. */
export function specOperations(spec: Json, specUrl: string): { ops: SpecOperation[]; skipped: SpecCheckResult['skipped'] } {
  const origin = new URL(specUrl).origin;
  let base = '';
  if (typeof spec['openapi'] === 'string') {
    const server = Array.isArray(spec['servers']) && isObj(spec['servers'][0]) ? String(spec['servers'][0]['url'] ?? '') : '';
    if (server) {
      const u = new URL(server, specUrl);
      if (u.origin !== origin) return { ops: [], skipped: [{ path: '*', reason: `the API is described on another address (${u.origin}); Proov calls only the site's own` }] };
      base = u.pathname.replace(/\/+$/, '');
    }
  } else {
    if (typeof spec['host'] === 'string' && spec['host'] !== new URL(specUrl).host) return { ops: [], skipped: [{ path: '*', reason: `the API is described on another host (${spec['host']}); Proov calls only the site's own` }] };
    base = typeof spec['basePath'] === 'string' ? spec['basePath'].replace(/\/+$/, '') : '';
  }
  const globalSecurity = spec['security'];
  const ops: SpecOperation[] = [];
  const skipped: SpecCheckResult['skipped'] = [];
  for (const [path, item] of Object.entries(spec['paths'] as Json)) {
    if (!isObj(item) || !isObj(item['get'])) continue;
    const op = item['get'];
    const params = [...(Array.isArray(item['parameters']) ? item['parameters'] : []), ...(Array.isArray(op['parameters']) ? op['parameters'] : [])]
      .map((p) => resolve(spec, p))
      .filter(isObj);
    let filled = path;
    const query = new URLSearchParams();
    let missing: string | null = null;
    for (const p of params) {
      const name = String(p['name'] ?? '');
      const where = p['in'];
      if (where === 'path' || (where === 'query' && p['required'] === true)) {
        const v = exampleOf(spec, p);
        if (v === null) {
          missing = name;
          break;
        }
        if (where === 'path') filled = filled.replace(`{${name}}`, encodeURIComponent(v));
        else query.set(name, v);
      } else if (where === 'header' && p['required'] === true) {
        missing = `header ${name}`;
        break;
      }
    }
    if (missing !== null || /\{[^}]+\}/.test(filled)) {
      skipped.push({ path, reason: `needs a value for ${missing ?? 'a path part'} the description gives no example of` });
      continue;
    }
    const security = op['security'] ?? globalSecurity;
    // An empty requirement ({}) in the list means "no credentials" is also allowed.
    const secured = Array.isArray(security) && security.length > 0 && security.every((r) => isObj(r) && Object.keys(r).length > 0);
    const responses = isObj(op['responses']) ? op['responses'] : {};
    const qs = query.toString();
    ops.push({ path, url: `${origin}${base}${filled}${qs ? `?${qs}` : ''}`, secured, responses });
  }
  return { ops, skipped };
}

/** The documented JSON schema for a status: exact, then 2XX-style, then default. */
function schemaFor(spec: Json, op: SpecOperation, status: number): unknown {
  const r = op.responses[String(status)] ?? op.responses[`${String(status)[0]}XX`] ?? op.responses['default'];
  const res = resolve(spec, r);
  if (!isObj(res)) return undefined;
  if (isObj(res['content'])) {
    const content = res['content'];
    const json = Object.entries(content).find(([type]) => /json/i.test(type))?.[1];
    return isObj(json) ? resolve(spec, json['schema']) : undefined;
  }
  return resolve(spec, res['schema']); // Swagger 2
}

const article = (t: string) => (/^[aeiou]/.test(t) ? `an ${t}` : `a ${t}`);
const typeOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? 'number' : typeof v);

/** How a JSON answer differs from its schema at the top level (and in the first list item); [] when it matches. */
export function shapeProblems(spec: Json, schema: unknown, body: unknown): string[] {
  const s = resolve(spec, schema);
  if (!isObj(s)) return [];
  const t = typeof s['type'] === 'string' ? s['type'] : isObj(s['properties']) ? 'object' : null;
  const actual = typeOf(body);
  if (t && !(t === actual || (t === 'integer' && actual === 'number') || (s['nullable'] === true && actual === 'null'))) return [`the answer is ${article(actual)}, documented as ${article(t)}`];
  if (t === 'array' && Array.isArray(body) && body.length) return shapeProblems(spec, s['items'], body[0]).map((p) => `first item: ${p}`);
  if (isObj(body) && Array.isArray(s['required'])) {
    const missing = s['required'].filter((k): k is string => typeof k === 'string' && !(k in body));
    if (missing.length) return [`required field${missing.length > 1 ? 's' : ''} missing: ${missing.slice(0, 5).join(', ')}`];
  }
  return [];
}

/** Text that says "log in first", even with a 200. */
const LOGIN_WALL = /unauthori[sz]ed|unauthenticated|not authenticated|login required|log in|sign in|forbidden|access denied|invalid token|missing token/i;

interface Answer {
  status: number;
  type: string;
  text: string;
  /** The body was longer than MAX_BODY and was cut: never read as a description. */
  cut: boolean;
}

async function call(f: typeof fetch, url: string, ua: string, accept = 'application/json'): Promise<Answer | null> {
  try {
    const r = await f(url, { redirect: 'manual', headers: { accept, 'user-agent': ua }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const { text, cut } = await readCappedText(r, MAX_BODY);
    return { status: r.status, type: r.headers.get('content-type') ?? '', text, cut };
  } catch {
    return null;
  }
}

const parse = (a: Answer): unknown => {
  if (!/json/i.test(a.type)) return undefined;
  try {
    return JSON.parse(a.text) as unknown;
  } catch {
    return undefined;
  }
};

const YAML_PATH = /\.ya?ml$/;

/** A description body: JSON by its type, YAML at a .yaml / .yml address (served as YAML, text or
 *  octet-stream). The YAML parser refuses alias bombs (over 100 aliases), runs no tags and reads
 *  YAML 1.2 core types only; a body that does not parse is not a description ('error' throws on
 *  a parse error — 'silent' would drop it — and keeps the site's warnings out of our logs). */
export function readSpec(path: string, type: string, text: string): unknown {
  if (/json/i.test(type)) return parse({ status: 200, type, text, cut: false });
  if (!YAML_PATH.test(path) || /html/i.test(type)) return undefined;
  try {
    return parseYaml(text, { logLevel: 'error', maxAliasCount: 100 }) as unknown;
  } catch {
    return undefined;
  }
}

/** Find the site's API description and hold each documented read to it. */
export async function runSpecChecks(o: { origin: string; fetch: typeof fetch; userAgent: string }): Promise<SpecCheckResult> {
  const out: SpecCheckResult = { specUrl: null, operations: 0, checked: 0, answered: 0, skipped: [], reads: [], candidates: [] };
  let spec: Json | null = null;
  for (const p of SPEC_PATHS) {
    const url = `${o.origin}${p}`;
    const a = await call(o.fetch, url, o.userAgent, YAML_PATH.test(p) ? 'application/yaml, text/yaml, */*' : 'application/json');
    if (!a || a.status !== 200) continue;
    if (a.cut) {
      // Part of a description could drop an endpoint's "no login needed" and make a false finding.
      if (/html/i.test(a.type) || !/\b(?:openapi|swagger)["']?\s*:\s*["']?[23]\./.test(a.text.slice(0, 4000))) continue;
      out.specUrl = url;
      out.skipped.push({ path: '*', reason: `it is larger than ${MAX_BODY / 1_000_000} MB, the most Proov reads` });
      return out;
    }
    const body = readSpec(p, a.type, a.text);
    if (isSpec(body)) {
      spec = body;
      out.specUrl = url;
      break;
    }
  }
  if (!spec || !out.specUrl) return out;
  const { ops, skipped } = specOperations(spec, out.specUrl);
  out.operations = ops.length + skipped.filter((s) => s.path !== '*').length;
  out.skipped = skipped;
  out.reads = ops.map((op) => ({ url: op.url, secured: op.secured }));
  for (const op of ops.slice(MAX_CALLS)) out.skipped.push({ path: op.path, reason: `over the ${MAX_CALLS}-call limit of one scan` });
  for (const op of ops.slice(0, MAX_CALLS)) {
    const a = await call(o.fetch, op.url, o.userAgent);
    if (!a) {
      out.skipped.push({ path: op.path, reason: 'did not answer in time' });
      continue;
    }
    out.checked++;
    if (a.status >= 200 && a.status < 300) out.answered++;
    const body = parse(a);
    const at = `GET ${op.url}`;
    // Data, not an empty list or object: an empty answer to a visitor can be how the API says "none for you".
    const hasData = body === undefined ? a.text.trim().length > 0 : Array.isArray(body) ? body.length > 0 : isObj(body) ? Object.keys(body).length > 0 : body !== null;
    if (op.secured && a.status >= 200 && a.status < 300 && hasData && !LOGIN_WALL.test(a.text.slice(0, 500))) {
      out.candidates.push({
        detector: 'api-spec',
        ruleId: 'api-auth-not-enforced',
        category: 'security',
        severity: 'S2',
        oracle: 'claims',
        deterministic: true,
        title: `${op.path} answers without a login that the API description requires`,
        locator: at,
        detail: `The site's API description (${out.specUrl}) says GET ${op.path} needs credentials; called with none, it answered ${a.status} with ${a.text.length} bytes${typeof body === 'object' && body !== null ? ` of JSON (${Array.isArray(body) ? `a list of ${body.length}` : `fields: ${Object.keys(body).slice(0, 8).join(', ')}`})` : ''}. Values are not shown here.`,
      });
      continue;
    }
    if (a.status >= 500) {
      // A server error on a plain documented read: asked once more before it is a bug.
      const again = await call(o.fetch, op.url, o.userAgent);
      out.candidates.push({
        detector: 'api-spec',
        ruleId: 'api-spec-server-error',
        category: 'functional',
        severity: 'S2',
        oracle: 'claims',
        deterministic: true,
        reproductions: again && again.status >= 500 ? 2 : 1,
        ...(again && again.status >= 500 ? {} : { needsReview: true }),
        title: `${op.path} fails with a server error`,
        locator: at,
        detail: `A documented read (${out.specUrl}) answered ${a.status}${again ? ` and then ${again.status}` : ''} to a plain GET with no values Proov made up.`,
      });
      continue;
    }
    if (a.status >= 200 && a.status < 300 && body !== undefined) {
      const problems = shapeProblems(spec, schemaFor(spec, op, a.status), body);
      if (problems.length) {
        out.candidates.push({
          detector: 'api-spec',
          ruleId: 'api-spec-mismatch',
          category: 'functional',
          severity: 'S3',
          oracle: 'claims',
          deterministic: true,
          title: `${op.path} answers differently from its API description`,
          locator: at,
          detail: `GET ${op.path} answered ${a.status}, and ${problems.join('; ')} (${out.specUrl}). Apps built on the description — mobile apps, partners, generated clients — read this answer wrongly.`,
        });
      }
    }
  }
  return out;
}

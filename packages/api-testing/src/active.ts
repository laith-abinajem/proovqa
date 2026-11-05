// Calling the API a change touched, past the UI (rulebook § 12): a valid call must answer as promised,
// bad input must get a 4xx and never a server error, and a signed-in endpoint must refuse a visitor.

import { redactUrl, shapeOf, stackTraceIn, type DetectorCandidate } from '@proov/browser';
import { loggedInUrlRisk } from '@proov/safety';

export type ApiMethod = 'GET' | 'POST' | 'PUT' | 'PATCH';

export interface ApiCheck {
  name: string;
  method: ApiMethod;
  /** The full address, on the site's own origin. */
  url: string;
  /** Call it signed in as this saved test account. */
  role?: string;
  /** A valid JSON body, for a write. */
  body?: Record<string, unknown>;
  /** What a right answer holds, in plain words. */
  verify: string;
  /** What a valid call answers; any 2xx when not given. */
  expectStatus?: number[];
  /** Fields the answer must have, as shapeOf names them: "total", "items[].price". */
  expectFields?: string[];
  /** The address holds a malformed id, so there is no valid call: only that it must not break. */
  malformedOnly?: true;
}

export interface ApiRequest {
  method: ApiMethod;
  url: string;
  body?: string;
}

export interface ApiAnswer {
  status: number;
  contentType: string;
  text: string;
}

export type ApiSend = (req: ApiRequest) => Promise<ApiAnswer>;

export type ApiOutcome = 'passed' | 'failed' | 'not-verified';

export interface ApiCheckRun {
  outcome: ApiOutcome;
  /** One line per call, for a person to read. */
  steps: string[];
  reason?: string;
  candidates: DetectorCandidate[];
}

export const MAX_API_CHECKS = 6;
const MAX_SWEEP = 12;
const PUBLIC_ENDPOINT = /^\/$|^\/(health|healthz|status|ping|ready|live|version|metrics|login|signin|sign-in|signup|sign-up|register|forgot-password|reset-password|pricing|about|contact|terms|privacy)\b|^\/(api\/)?(openapi|swagger|api-docs|v\d+\/api-docs|docs)\b/i;
const MAX_BAD_CASES = 6;
const LONG_TEXT = 'x'.repeat(10_001);
const METHODS = new Set<string>(['GET', 'POST', 'PUT', 'PATCH']);
const WRITES = new Set<ApiMethod>(['POST', 'PUT', 'PATCH']);
const ID_SEGMENT = /^(\d+|[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{24,32})$/i;

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Validates one API check from the model: the site's own address, no delete, nothing that logs out or removes data. */
export function apiCheckFrom(v: unknown, origin: string, roles: string[]): ApiCheck | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const method = text(r['method'], 10).toUpperCase();
  const name = text(r['name'], 120);
  const verify = text(r['verify'], 400);
  const path = text(r['path'], 1000);
  if (!METHODS.has(method) || !name || !verify || !path) return null;
  let url: string;
  try {
    const u = new URL(path, origin);
    if (u.origin !== new URL(origin).origin) return null;
    url = u.toString();
  } catch {
    return null;
  }
  if (loggedInUrlRisk(url)) return null;
  const role = text(r['role'], 60);
  const body = r['body'];
  // A method override would turn a write into the delete this check never sends.
  if (/[?&]_method=/i.test(url) || (body && typeof body === 'object' && Object.keys(body).some((k) => k.toLowerCase() === '_method'))) return null;
  const statuses = (Array.isArray(r['expectStatus']) ? r['expectStatus'] : []).filter((s): s is number => Number.isInteger(s) && (s as number) >= 100 && (s as number) < 600).slice(0, 5);
  const fields = (Array.isArray(r['expectFields']) ? r['expectFields'] : []).map((f) => text(f, 120)).filter(Boolean).slice(0, 20);
  return {
    name,
    method: method as ApiMethod,
    url,
    verify,
    ...(role && roles.includes(role) ? { role } : {}),
    ...(body && typeof body === 'object' && !Array.isArray(body) && WRITES.has(method as ApiMethod) ? { body: body as Record<string, unknown> } : {}),
    ...(statuses.length ? { expectStatus: statuses } : {}),
    ...(fields.length ? { expectFields: fields } : {}),
  };
}

function wrongType(v: unknown): unknown {
  if (typeof v === 'string' || v === null) return 12345;
  if (typeof v === 'number') return 'not-a-number';
  if (typeof v === 'boolean') return 'not-a-boolean';
  return 'not-a-list';
}

/** The bad requests a check is tried with. None names another record: a malformed id, never someone else's.
 *  `where` is how a finding names the endpoint, the same whatever values the check happened to use. */
export function badInputCases(check: ApiCheck): { label: string; where: string; req: ApiRequest }[] {
  const out: { label: string; where: string; req: ApiRequest }[] = [];
  const u = new URL(check.url);
  const segments = u.pathname.split('/');
  const idAt = segments.map((s) => ID_SEGMENT.test(s)).lastIndexOf(true);
  const validBody = check.body ? JSON.stringify(check.body) : undefined;
  if (idAt >= 0) {
    const bad = new URL(check.url);
    bad.pathname = segments.map((s, i) => (i === idAt ? 'not-a-real-id' : s)).join('/');
    out.push({ label: 'a malformed id', where: `${check.method} ${bad.pathname}`, req: { method: check.method, url: bad.toString(), ...(validBody ? { body: validBody } : {}) } });
  }
  if (!WRITES.has(check.method)) {
    for (const [name, value] of [...u.searchParams].filter(([, v]) => /^\d+$/.test(v)).slice(0, 2)) {
      const bad = new URL(check.url);
      bad.searchParams.set(name, `not-${value}`);
      out.push({ label: `"${name}" not a number`, where: `${check.method} ${u.pathname}?${name}=…`, req: { method: check.method, url: bad.toString() } });
    }
    return out.slice(0, MAX_BAD_CASES);
  }
  const write = (label: string, body: string) => out.push({ label, where: `${check.method} ${u.pathname}`, req: { method: check.method, url: check.url, body } });
  write('an empty body', '{}');
  write('broken JSON', '{"broken":');
  const fields = Object.entries(check.body ?? {});
  for (const [name, value] of fields.slice(0, 2)) write(`"${name}" as the wrong type`, JSON.stringify({ ...check.body, [name]: wrongType(value) }));
  const longField = fields.find(([, value]) => typeof value === 'string');
  if (longField) write(`"${longField[0]}" far too long`, JSON.stringify({ ...check.body, [longField[0]]: LONG_TEXT }));
  return out.slice(0, MAX_BAD_CASES);
}

/** A segment of a code route that names a record: /a/:id, /a/{id}, /a/<int:id>, /a/[id], /a/${id}, /a/42. */
const namesRecord = (segment: string) => ID_SEGMENT.test(segment) || /[:{}<>[\]$*]/.test(segment);

/** The reads no plan chose: what the pages themselves called, and what the changed code declares. The
 *  pages' own addresses are safe to call again as the same account; a route with an id gets a malformed
 *  one, never a guess that could be another person's record. */
export function sweepChecks(o: { origin: string; seen: { method: string; url: string; role?: string; hasCredential: boolean }[]; routes: string[]; planned: ApiCheck[]; roles: string[] }): ApiCheck[] {
  const templateOf = (url: string) => {
    try {
      return decodeURI(new URL(url).pathname).split('/').map((s) => (namesRecord(s) ? ':id' : s)).join('/');
    } catch {
      return url;
    }
  };
  const taken = new Set(o.planned.filter((c) => c.method === 'GET').map((c) => templateOf(c.url)));
  // Open to everyone on purpose: answering a visitor says nothing about them.
  const isPublic = (url: string) => PUBLIC_ENDPOINT.test(new URL(url).pathname);
  const verify = 'It answers without a server error, and refuses a visitor when it needs a login';
  const out: ApiCheck[] = [];
  const onSite = (url: string) => {
    try {
      return new URL(url).origin === new URL(o.origin).origin && !loggedInUrlRisk(url);
    } catch {
      return false;
    }
  };
  for (const call of o.seen) {
    if (call.method !== 'GET' || call.hasCredential || !onSite(call.url)) continue;
    const t = templateOf(call.url);
    if (taken.has(t)) continue;
    taken.add(t);
    out.push({ name: `GET ${t}`, method: 'GET', url: call.url, verify, ...(call.role && !isPublic(call.url) ? { role: call.role } : {}) });
  }
  for (const route of o.routes) {
    const m = /^GET (\/\S*)$/.exec(route);
    if (!m) continue;
    const path = m[1]!;
    const t = path.split('/').map((s) => (namesRecord(s) ? ':id' : s)).join('/');
    if (taken.has(t) || !onSite(`${o.origin}${path}`)) continue;
    taken.add(t);
    const segments = path.split('/');
    const hasParam = segments.some(namesRecord);
    const role = o.roles[0];
    out.push({
      name: `GET ${t}`,
      method: 'GET',
      url: `${o.origin}${segments.map((s) => (namesRecord(s) ? 'not-a-real-id' : s)).join('/')}`,
      verify,
      ...(role && !isPublic(`${o.origin}${path}`) ? { role } : {}),
      ...(hasParam ? { malformedOnly: true as const } : {}),
    });
  }
  return out.slice(0, MAX_SWEEP);
}

const whereOf = (req: ApiRequest) => {
  const u = new URL(redactUrl(req.url).url);
  return `${req.method} ${u.pathname}${u.search}`;
};

/** The call as a command a person can run; a login's credentials are never in it. */
export function curlOf(req: ApiRequest, role?: string): string {
  const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  const shortBody = req.body && req.body.length > 300 ? `${req.body.slice(0, 300)}…` : req.body;
  return [`curl -X ${req.method} ${quote(redactUrl(req.url).url)}`, ...(shortBody ? [`-H 'content-type: application/json' -d ${quote(shortBody)}`] : []), ...(role ? [`(signed in as ${role})`] : [])].join(' ');
}

const parsed = (a: ApiAnswer): unknown => {
  try {
    return JSON.parse(a.text) as unknown;
  } catch {
    return undefined;
  }
};

const isOk = (status: number) => status >= 200 && status < 300;

type Verdict = { ok: true } | { ok: false; why: string; doubt?: true };

/** What a valid call's answer proves. A 4xx or a redirect may be Proov's own request or login at fault: never a bug. */
function judgeValid(check: ApiCheck, a: ApiAnswer): Verdict {
  if (a.status >= 500) return { ok: false, why: `It answered ${a.status}, a server error.` };
  const expected = check.expectStatus?.includes(a.status) ?? isOk(a.status);
  if (!expected) {
    if (a.status === 401 || a.status === 403) return { ok: false, doubt: true, why: `It answered ${a.status}: the call needs a login or a permission Proov did not have.` };
    if (a.status === 404 || a.status === 405) return { ok: false, doubt: true, why: `It answered ${a.status}: Proov may have the wrong address for this endpoint.` };
    if (a.status >= 300 && a.status < 400) return { ok: false, doubt: true, why: `It answered ${a.status}, a redirect, perhaps to the login page.` };
    if (a.status >= 400) return { ok: false, doubt: true, why: `It answered ${a.status}: the request Proov wrote may be wrong.` };
    return { ok: false, why: `It answered ${a.status}, not ${check.expectStatus?.join(' or ')}.` };
  }
  if (check.expectFields?.length) {
    const body = parsed(a);
    if (body === undefined) return { ok: false, why: `Its answer is not JSON, so it lacks: ${check.expectFields.join(', ')}.` };
    const shape = shapeOf(body);
    // A model writes a list's first item as items.0.price or items[0].price; the shape says items[].price.
    const missing = check.expectFields.filter((f) => {
      const field = f.replace(/\.\d+(?=\.|$)|\[\d+\]/g, '[]');
      return !(field in shape) && !Object.keys(shape).some((k) => k.startsWith(`${field}.`) || k.startsWith(`${field}[]`));
    });
    if (missing.length) return { ok: false, why: `Its answer lacks: ${missing.join(', ')}.` };
  }
  return { ok: true };
}

const shapeKeys = (a: ApiAnswer) => {
  const body = parsed(a);
  return body === undefined ? null : Object.keys(shapeOf(body)).sort().join();
};

const pauseBetweenCalls = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A route with an id Proov cannot know: only that a malformed one gets an answer, not a crash. */
async function malformedOnly(check: ApiCheck, send: ApiSend, steps: string[], candidates: DetectorCandidate[], pauseMs: number): Promise<ApiCheckRun> {
  const req: ApiRequest = { method: check.method, url: check.url };
  const where = whereOf(req);
  try {
    const a = await send(req);
    steps.push(`${steps.length + 1}. ${where} answered ${a.status}`);
    if (a.status < 500) return { outcome: 'passed', steps, candidates };
    await pauseBetweenCalls(pauseMs);
    const again = await send(req);
    const twice = again.status >= 500;
    candidates.push({
      detector: 'api-change',
      ruleId: 'api-bad-input-server-error',
      category: 'api',
      severity: 'S2',
      oracle: 'standards',
      deterministic: true,
      reproductions: twice ? 2 : 1,
      ...(twice ? {} : { needsReview: true }),
      title: `${where} answers a server error on bad input`,
      locator: `${where}:a malformed id`,
      detail: `With a malformed id it answered ${a.status}${twice ? ', twice' : ` and then ${again.status}`}. A wrong request must get a 4xx with a usable message.\nRequest: ${curlOf(req, check.role)}`,
    });
    return twice ? { outcome: 'failed', steps, reason: `With a malformed id it answered ${a.status}, a server error, twice. A wrong request must get a 4xx with a usable message.`, candidates } : { outcome: 'passed', steps, candidates };
  } catch (e) {
    return { outcome: 'not-verified', steps, reason: `The call could not be made: ${(e as Error).message.split('\n')[0]}`, candidates };
  }
}

/** Runs one check, one call at a time. A failure is asked once more before it is reported. */
export async function runApiCheck(check: ApiCheck, o: { send: ApiSend; sendAsVisitor?: ApiSend; allowWrites: boolean; pauseMs?: number; otherAccounts?: string[] }): Promise<ApiCheckRun> {
  const write = WRITES.has(check.method);
  const steps: string[] = [];
  const candidates: DetectorCandidate[] = [];
  const pause = () => pauseBetweenCalls(o.pauseMs ?? 100);
  const line = (what: string) => steps.push(`${steps.length + 1}. ${what}`);
  if (write && !o.allowWrites) return { outcome: 'not-verified', steps, reason: `${check.method} changes data, so Proov calls it only on a test site (scan it as a test site).`, candidates };
  if (check.malformedOnly) return malformedOnly(check, o.send, steps, candidates, o.pauseMs ?? 100);

  const valid: ApiRequest = { method: check.method, url: check.url, ...(check.body ? { body: JSON.stringify(check.body) } : {}) };
  const where = whereOf(valid);
  const endpoint = `${check.method} ${new URL(check.url).pathname}`;
  const curl = (req: ApiRequest, role = check.role) => curlOf(req, role);
  let outcome: ApiOutcome = 'passed';
  let reason: string | undefined;
  try {
    const first = await o.send(valid);
    let verdict = judgeValid(check, first);
    line(`${where}${check.role ? ` as ${check.role}` : ''} answered ${first.status}${verdict.ok ? '' : `: ${verdict.why}`}`);
    if (!verdict.ok && !verdict.doubt) {
      await pause();
      const again = await o.send(valid);
      const second = judgeValid(check, again);
      line(`The same call again answered ${again.status}`);
      if (second.ok) {
        [outcome, reason] = ['not-verified', `It failed once, then worked: ${verdict.why}`];
        verdict = second;
      } else {
        [outcome, reason] = ['failed', verdict.why];
        candidates.push({
          detector: 'api-change',
          ruleId: 'api-check-failed',
          category: 'api',
          severity: 'S2',
          oracle: 'purpose',
          deterministic: true,
          reproductions: 2,
          title: `The API does not do what the change promised: ${check.name}`,
          locator: `${where}:${check.name}`,
          detail: `${verdict.why}\nRequest: ${curl(valid)}`,
        });
      }
    } else if (!verdict.ok) {
      [outcome, reason] = ['not-verified', verdict.why];
    }
    const showsInside = stackTraceIn(first.text);
    if (showsInside) {
      candidates.push({
        detector: 'api-change',
        ruleId: 'api-error-details',
        category: 'security',
        severity: 'S2',
        oracle: 'standards',
        deterministic: true,
        title: `API error answer shows internal details: ${endpoint}`,
        locator: `${endpoint}:valid`,
        detail: `It answered ${first.status} and shows ${showsInside}.\nRequest: ${curl(valid)}`,
      });
    }
    const someoneElse = isOk(first.status) ? o.otherAccounts?.find((name) => name.length >= 5 && first.text.toLowerCase().includes(name.toLowerCase())) : undefined;
    if (someoneElse) {
      candidates.push({
        detector: 'api-change',
        ruleId: 'api-other-account-data',
        category: 'security',
        severity: 'S1',
        oracle: 'purpose',
        deterministic: true,
        needsReview: true,
        title: `${endpoint} shows another account's data`,
        locator: `${endpoint}:another-account`,
        detail: `Signed in as ${check.role}, its answer holds "${someoneElse}", another test account. If this account may see it, mark this as not a bug.\nRequest: ${curl(valid)}`,
      });
    }

    for (const c of badInputCases(check)) {
      await pause();
      const a = await o.send(c.req);
      const internal = stackTraceIn(a.text);
      line(`With ${c.label} it answered ${a.status}`);
      if (a.status >= 500) {
        await pause();
        const again = await o.send(c.req);
        const twice = again.status >= 500;
        if (twice) {
          [outcome, reason] = ['failed', `With ${c.label} it answered ${a.status}, a server error, twice. A wrong request must get a 4xx with a usable message.`];
          line(`With ${c.label} again it answered ${again.status}`);
        }
        candidates.push({
          detector: 'api-change',
          ruleId: 'api-bad-input-server-error',
          category: 'api',
          severity: 'S2',
          oracle: 'standards',
          deterministic: true,
          reproductions: twice ? 2 : 1,
          ...(twice ? {} : { needsReview: true }),
          title: `${c.where} answers a server error on bad input`,
          locator: `${endpoint}:${c.label}`,
          detail: `With ${c.label} it answered ${a.status}${twice ? ', twice' : ` and then ${again.status}`}. A wrong request must get a 4xx with a usable message.\nRequest: ${curl(c.req)}`,
        });
      } else if (internal) {
        candidates.push({
          detector: 'api-change',
          ruleId: 'api-error-details',
          category: 'security',
          severity: 'S2',
          oracle: 'standards',
          deterministic: true,
          title: `API error answer shows internal details: ${c.where}`,
          locator: `${endpoint}:${c.label}`,
          detail: `With ${c.label} it answered ${a.status} and shows ${internal}.\nRequest: ${curl(c.req)}`,
        });
      } else if (write && isOk(a.status) && c.label !== 'a malformed id') {
        candidates.push({
          detector: 'api-change',
          ruleId: 'api-accepts-bad-input',
          category: 'api',
          severity: 'S3',
          oracle: 'standards',
          deterministic: true,
          needsReview: true,
          title: `${endpoint} accepts bad input`,
          locator: `${endpoint}:${c.label}`,
          detail: `With ${c.label} it answered ${a.status}. Check whether the server should refuse this.\nRequest: ${curl(c.req)}`,
        });
      }
    }

    if (check.role && o.sendAsVisitor && isOk(first.status)) {
      await pause();
      const visitor = await o.sendAsVisitor(valid);
      line(`With no login it answered ${visitor.status}`);
      const known = shapeKeys(first);
      if (isOk(visitor.status) && (known ? known === shapeKeys(visitor) : visitor.text === first.text)) {
        candidates.push({
          detector: 'api-change',
          ruleId: 'api-open-without-login',
          category: 'security',
          severity: 'S2',
          oracle: 'purpose',
          deterministic: true,
          needsReview: true,
          title: `${endpoint} answers without a login`,
          locator: `${endpoint}:no-login`,
          detail: `Signed in as ${check.role} and with no login at all, it answered ${visitor.status} with the same structure. If this endpoint is meant to be public, mark this as not a bug.\nRequest: ${curl(valid, '')}`,
        });
      }
    }
  } catch (e) {
    return { outcome: outcome === 'failed' ? 'failed' : 'not-verified', steps, reason: reason ?? `The call could not be made: ${(e as Error).message.split('\n')[0]}`, candidates };
  }
  return { outcome, steps, ...(reason ? { reason } : {}), candidates };
}

// Calling the API a change touched, past the UI (rulebook § 12): a valid call must answer as promised,
// bad input must get a 4xx and never a server error, and a signed-in endpoint must refuse a visitor.

import { answerForReview, redactUrl, shapeOf, stackTraceIn, type DetectorCandidate } from '@proov/browser';
import { loggedInUrlRisk } from '@proov/safety';
import { Kind, parse as parseGraphql, type SelectionSetNode } from 'graphql';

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
  /** A GraphQL query: a POST that only reads, so it runs where writes do not. Set from the body, never by the model. */
  readOnly?: true;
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
  /** It answered as a working call does, 2xx and as promised: a refusal alone proves little. */
  answered?: true;
  /** The failure was a field its answer does not have: the check's own guess, perhaps. */
  lacks?: { why: string; structure: string[] };
  /** The request that reproduces the failure. */
  curl?: string;
  /** It promised to refuse someone, and answered them. */
  refusalBroken?: true;
  /** What a call that passed answered, secret fields gone, for a second look at whether it shows the
   *  promise. Never stored. None when the answer is not JSON. */
  answer?: string;
  /** A call that passed answered an HTML page: a second look can read what that page shows. */
  answeredPage?: true;
  /** The fields it named are in the answer under another path: only its guess at the structure failed. */
  guessed?: true;
  /** Bad input that broke the endpoint twice: its own problem, whatever this check promised. */
  crashes?: ApiCrash[];
}

export interface ApiCrash {
  where: string;
  label: string;
  status: number;
  url: string;
  curl: string;
}

export const MAX_API_CHECKS = 6;
const MAX_SWEEP = 12;
const PUBLIC_ENDPOINT = /^\/$|^\/(health|healthz|status|ping|ready|live|version|metrics|login|signin|sign-in|signup|sign-up|register|forgot-password|reset-password|pricing|about|contact|terms|privacy)\b|^\/(api\/)?(openapi|swagger|api-docs|v\d+\/api-docs|docs)\b/i;
const MAX_BAD_CASES = 6;
const LONG_TEXT = 'x'.repeat(10_001);
const METHODS = new Set<string>(['GET', 'POST', 'PUT', 'PATCH']);
const WRITES = new Set<ApiMethod>(['POST', 'PUT', 'PATCH']);
const ID_SEGMENT = /^(\d+|[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{24,32})$/i;
/** What a visitor may be answered by an endpoint no plan chose: it opens, it refuses, or it sends them to sign in. */
const ANSWERS_A_VISITOR = [200, 201, 202, 204, 301, 302, 303, 307, 308, 401, 403];

// GraphQL keeps everything behind one POST, so what a call does is in its document. Its own parser reads
// it: comments, strings and ignored commas cannot hide or fake an operation from that.
const GRAPHQL_PATH = /\/(graphql|gql)\/?$/i;
/** An action, by name, wherever it is: an API may put one under a query too. */
const GRAPHQL_ACTION = /delete|remove|destroy|purge|erase|log_?(out|off)|sign_?(out|off)|end_?session|pay(?!load|ment)|charge|checkout|purchase|place_?order|register|sign_?up|cancel|refund|create_?account|reset_?password/i;
/** A read named as a write: a verb and what it acts on. A plain `post` or `tag` is a thing, and stays a read. */
const GRAPHQL_WRITE_NAME = /^(add|update|edit|rename|save|set|mark|toggle|attach|assign|change|patch|upsert|create|put|post|move|place|make|submit|send|run|start|stop|confirm|approve|reject)[A-Z_]/;
const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);
/** A write Proov may send on a test site: its name starts as an ordinary edit, and says nothing it never does.
 *  A list of what is allowed, as no list of what is refused can name every action an API may have. */
const GRAPHQL_EDIT = /^(add|update|edit|rename|save|set|mark|toggle|tag|attach|assign|change|patch|upsert|create|put|post|move|archive|unarchive)([A-Z_]|$)/;
/** A write's name as an edit is written, whichever way the API spells its first letter. */
const namedAsEdit = (name: string) => GRAPHQL_EDIT.test(lowerFirst(name));
/** A read that may do something: an action by name, or named as a write. */
const readActs = (name: string) => GRAPHQL_ACTION.test(name) || GRAPHQL_WRITE_NAME.test(lowerFirst(name));
const GRAPHQL_NEVER = new RegExp(`${GRAPHQL_ACTION.source}|pay|order|buy|subscribe|invite|transfer|withdraw|deactivate|disable|(create|add).*(user|account|customer|member|admin|tenant|org)|(change|set)_?password|impersonate`, 'i');
const GRAPHQL_BODY_KEYS = new Set(['query', 'variables', 'operationName']);
const GRAPHQL_MAX_TOKENS = 5000;
const MAX_GRAPHQL_FIELDS = 12;

interface GraphqlDoc {
  /** Every operation is a query. */
  reads: boolean;
  /** What it asks for at the top of each operation, by real name, through any fragment. */
  fields: string[];
  /** Those it asks for with no arguments. */
  plain: string[];
  /** What it asks for below them: an API may group its writes under a name. */
  below: string[];
}

/** A document, read by GraphQL's own parser, or null when the text is not one. */
function readGraphql(source: string): GraphqlDoc | null {
  let document;
  try {
    document = parseGraphql(source, { noLocation: true, maxTokens: GRAPHQL_MAX_TOKENS });
  } catch {
    return null;
  }
  const out: GraphqlDoc = { reads: true, fields: [], plain: [], below: [] };
  const fragments = new Map(document.definitions.flatMap((d) => (d.kind === Kind.FRAGMENT_DEFINITION ? [[d.name.value, d] as const] : [])));
  const walk = (set: SelectionSetNode, seen: Set<string>, top: boolean) => {
    for (const s of set.selections) {
      if (s.kind === Kind.FIELD) {
        (top ? out.fields : out.below).push(s.name.value);
        if (top && !s.arguments?.length) out.plain.push(s.name.value);
        if (s.selectionSet) walk(s.selectionSet, seen, false);
      } else if (s.kind === Kind.INLINE_FRAGMENT) {
        walk(s.selectionSet, seen, top);
      } else if (!seen.has(s.name.value)) {
        seen.add(s.name.value);
        const fragment = fragments.get(s.name.value);
        if (fragment) walk(fragment.selectionSet, seen, top);
      }
    }
  };
  let operations = 0;
  for (const d of document.definitions) {
    if (d.kind !== Kind.OPERATION_DEFINITION) continue;
    operations++;
    if (d.operation !== 'query') out.reads = false;
    walk(d.selectionSet, new Set(), true);
  }
  return operations ? out : { reads: false, fields: [], plain: [], below: [] };
}

const graphqlOf = (body: unknown): GraphqlDoc | null => {
  const q = (body as Record<string, unknown> | undefined)?.['query'];
  return typeof q === 'string' ? readGraphql(q) : null;
};

/** Every text a request carries that a server could run as a document. */
function textsOf(v: unknown, depth = 0): string[] {
  if (typeof v === 'string') return [v];
  if (depth >= 3 || !v || typeof v !== 'object') return [];
  return Object.values(v).flatMap((x) => textsOf(x, depth + 1));
}

/** Whether Proov never sends this: a document that does more than an ordinary edit or a plain read,
 *  wherever in the request it is, or at a GraphQL address anything that is not a document it can read. */
function graphqlRefused(body: unknown, address: URL): boolean {
  for (const t of address.searchParams.values()) {
    // A plain GET passes where writes are stopped by their method, so a write never goes in an address.
    const doc = readGraphql(t);
    if (doc && (!doc.reads || !doc.fields.length || doc.fields.some(readActs))) return true;
  }
  for (const t of textsOf(body)) {
    const doc = readGraphql(t);
    if (!doc) continue;
    if (!doc.fields.length) return true;
    if (doc.reads ? doc.fields.some(readActs) : !doc.fields.every((n) => namedAsEdit(n) && !GRAPHQL_NEVER.test(n)) || doc.below.some((n) => GRAPHQL_ACTION.test(n))) return true;
  }
  if (!GRAPHQL_PATH.test(address.pathname)) return false;
  const inAddress = address.searchParams.get('query');
  // A stored operation names no document Proov could read.
  if ((inAddress !== null && !readGraphql(inAddress)) || address.searchParams.has('extensions')) return true;
  return !!body && typeof body === 'object' && !graphqlOf(body);
}

// A REST write, by the address it goes to: what orders or pays anywhere, and a new record of who can sign in.
const WRITE_ACTS = /(^|-)(orders?|checkout|payments?|pay|charges?|purchases?|subscriptions?|subscribe|refunds?)(-|$)/;
const WRITE_MAKES_ACCOUNT = /(^|-)(users?|accounts?|members?|customers?|register|signup|sign-up)$/;

/** An address's segments as a server may route them: decoded, without `;x=1` or `.json`, in lower-case words
 *  joined by `-`, so `/api/placeOrder.json` and `/api/place_%6Frder` read alike. Null when it does not decode. */
function routedSegments(path: string): string[] | null {
  let decoded = path.split(/[?#]/)[0]!;
  try {
    for (let next = decodeURIComponent(decoded); next !== decoded; next = decodeURIComponent(decoded)) decoded = next;
  } catch {
    return null;
  }
  return decoded
    .split(/[/\\]/)
    .filter(Boolean)
    .map((segment) => segment.split(';')[0]!.replace(/\.[a-z0-9]+$/i, '').replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/[_.]/g, '-').toLowerCase());
}

/** Why Proov never sends this write, or null. Holds whatever a plan says, however the address is written. */
export function writeRefusal(method: string, path: string): string | null {
  if (method === 'GET') return null;
  const segments = routedSegments(path);
  if (!segments) return `${method} ${path} is an address Proov cannot read, so Proov never sends it.`;
  if (segments.some((segment) => WRITE_ACTS.test(segment))) return `${method} ${path} may pay or place an order, so Proov never sends it.`;
  if (method === 'POST' && WRITE_MAKES_ACCOUNT.test(segments.at(-1) ?? '')) return `${method} ${path} may make an account, so Proov never sends it.`;
  return null;
}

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
  const address = new URL(url);
  if (graphqlRefused(body, address)) return null;
  const doc = graphqlOf(body);
  const bodyKeys = body && typeof body === 'object' ? Object.keys(body) : [];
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
    // Nothing beside the document can run: an address's own query, a stored operation named in another key.
    ...(doc?.reads && method === 'POST' && GRAPHQL_PATH.test(address.pathname) && !address.search && bodyKeys.every((k) => GRAPHQL_BODY_KEYS.has(k)) ? { readOnly: true as const } : {}),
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
  if (graphqlOf(check.body)) {
    write('a broken query', JSON.stringify({ query: '{ broken' }));
    return out;
  }
  const fields = Object.entries(check.body ?? {});
  for (const [name, value] of fields.slice(0, 2)) write(`"${name}" as the wrong type`, JSON.stringify({ ...check.body, [name]: wrongType(value) }));
  const longField = fields.find(([, value]) => typeof value === 'string');
  if (longField) write(`"${longField[0]}" far too long`, JSON.stringify({ ...check.body, [longField[0]]: LONG_TEXT }));
  return out.slice(0, MAX_BAD_CASES);
}

/** A segment of a code route that names a record: /a/:id, /a/{id}, /a/<int:id>, /a/[id], /a/${id}, /a/42. */
const namesRecord = (segment: string) => ID_SEGMENT.test(segment) || /[:{}<>[\]$*]/.test(segment);

const STATIC_FILE = /\.(m?js|css|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|txt)$/i;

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
    if (call.method !== 'GET' || call.hasCredential || !onSite(call.url) || GRAPHQL_PATH.test(new URL(call.url).pathname)) continue;
    const t = templateOf(call.url);
    if (taken.has(t)) continue;
    taken.add(t);
    out.push({ name: `GET ${t}`, method: 'GET', url: call.url, verify, ...(call.role && !isPublic(call.url) ? { role: call.role } : { expectStatus: ANSWERS_A_VISITOR }) });
  }
  for (const route of o.routes) {
    const m = /^GET (\/\S*)$/.exec(route);
    if (!m) continue;
    const path = m[1]!;
    // A script, a style sheet or a picture the code serves is a file, not an endpoint.
    if (STATIC_FILE.test(path)) continue;
    const t = path.split('/').map((s) => (namesRecord(s) ? ':id' : s)).join('/');
    if (taken.has(t) || !onSite(`${o.origin}${path}`) || GRAPHQL_PATH.test(path.split('?')[0]!)) continue;
    taken.add(t);
    const segments = path.split('/');
    const hasParam = segments.some(namesRecord);
    const role = o.roles[0];
    out.push({
      name: `GET ${t}`,
      method: 'GET',
      url: `${o.origin}${segments.map((s) => (namesRecord(s) ? 'not-a-real-id' : s)).join('/')}`,
      verify,
      ...(role && !isPublic(`${o.origin}${path}`) ? { role } : { expectStatus: ANSWERS_A_VISITOR }),
      ...(hasParam ? { malformedOnly: true as const } : {}),
    });
  }
  return out.slice(0, MAX_SWEEP);
}

/** The first address that is a GraphQL API, of those on this site. Asking one what it can read is a POST, so
 *  an address no write may reach is never asked. */
export function graphqlEndpoint(urls: string[], origin: string): string | null {
  for (const url of urls) {
    try {
      const u = new URL(url);
      if (u.origin === origin && GRAPHQL_PATH.test(u.pathname) && !writeRefusal('POST', u.pathname)) return `${u.origin}${u.pathname}`;
    } catch {
      continue;
    }
  }
  return null;
}

/** Asks a GraphQL API what it can read: the types' fields, what each needs and what it answers. */
export const GRAPHQL_SCHEMA_QUERY =
  'query { __schema { queryType { name } mutationType { name } types { name fields { name args { name type { kind } defaultValue } type { kind name ofType { kind name ofType { kind name ofType { kind name } } } } } } } }';

interface TypeRef {
  kind?: string;
  name?: string | null;
  ofType?: TypeRef | null;
}
interface SchemaField {
  name?: string;
  args?: { name?: string; type?: { kind?: string }; defaultValue?: unknown }[];
  type?: TypeRef;
}
interface GraphqlSchema {
  queryType?: { name?: string } | null;
  mutationType?: { name?: string } | null;
  types?: { name?: string; fields?: SchemaField[] | null }[];
}
const MAX_GRAPHQL_OUTLINE = 60;
const GRAPHQL_NAME = /^[A-Za-z]\w*$/;

function schemaOf(answer: string): GraphqlSchema | undefined {
  try {
    return (JSON.parse(answer) as { data?: { __schema?: GraphqlSchema } }).data?.__schema;
  } catch {
    return undefined;
  }
}

/** The fields of a type that can be asked for with no selection and no value. */
const leavesOf = (types: Map<string | undefined, SchemaField[]>, t?: TypeRef) => (types.get(t?.name ?? '') ?? []).filter((s) => isLeaf(baseType(s.type)) && needsNothing(s) && GRAPHQL_NAME.test(s.name ?? ''));

const baseType = (t?: TypeRef): TypeRef | undefined => {
  let at = t;
  while (at?.ofType) at = at.ofType;
  return at;
};
const needsNothing = (f: SchemaField) => (f.args ?? []).every((a) => a.type?.kind !== 'NON_NULL' || a.defaultValue != null);
const isLeaf = (t?: TypeRef) => t?.kind === 'SCALAR' || t?.kind === 'ENUM';

/** What a GraphQL API lists about itself, one operation a line, for a planner to name real ones:
 *  "query invoice(id!) { id title }", "mutation addInvoice(title!, total) { id title }". */
export function graphqlOutline(answer: string): string[] {
  const schema = schemaOf(answer);
  const types = new Map((schema?.types ?? []).map((t) => [t.name, t.fields ?? []]));
  const lines: string[] = [];
  for (const [word, type] of [['query', schema?.queryType?.name ?? 'Query'], ['mutation', schema?.mutationType?.name ?? 'Mutation']] as const) {
    for (const field of types.get(type) ?? []) {
      if (!GRAPHQL_NAME.test(field.name ?? '')) continue;
      const args = (field.args ?? []).filter((a) => GRAPHQL_NAME.test(a.name ?? '')).map((a) => `${a.name}${a.type?.kind === 'NON_NULL' && a.defaultValue == null ? '!' : ''}`);
      const leaves = leavesOf(types, baseType(field.type)).map((s) => s.name);
      lines.push(`${word} ${field.name}${args.length ? `(${args.join(', ')})` : ''}${leaves.length ? ` { ${leaves.join(' ')} }` : ''}`);
    }
  }
  return lines.slice(0, MAX_GRAPHQL_OUTLINE);
}

/** The reads a GraphQL API lists about itself that need no value Proov would have to guess, each asked
 *  plainly: the change may break the call nobody thought to write. Empty when it lists nothing. */
export function graphqlSweep(o: { url: string; answer: string; role?: string; planned: ApiCheck[] }): ApiCheck[] {
  const schema = schemaOf(o.answer);
  const types = new Map((schema?.types ?? []).map((t) => [t.name, t.fields ?? []]));
  const reads = types.get(schema?.queryType?.name ?? 'Query') ?? [];
  const planned = new Set(o.planned.flatMap((c) => graphqlOf(c.body)?.plain ?? []));
  const out: ApiCheck[] = [];
  for (const field of reads) {
    const name = field.name ?? '';
    if (!GRAPHQL_NAME.test(name) || !needsNothing(field) || readActs(name)) continue;
    if (planned.has(name)) continue;
    const answers = baseType(field.type);
    const leaves = leavesOf(types, answers);
    if (!isLeaf(answers) && !leaves.length) continue;
    const query = isLeaf(answers) ? `query { ${name} }` : `query { ${name} { ${leaves.slice(0, MAX_GRAPHQL_FIELDS).map((s) => s.name).join(' ')} } }`;
    out.push({ name: `GraphQL ${name}`, method: 'POST', url: o.url, body: { query }, verify: 'It answers without an error, and refuses a visitor when it needs a login', readOnly: true, ...(o.role ? { role: o.role } : {}) });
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

/** GraphQL answers 200 whatever happened: its errors are in the answer. */
function graphqlError(a: ApiAnswer): { message: string; code: string } | null {
  const errors = (parsed(a) as { errors?: unknown } | null | undefined)?.errors;
  if (!Array.isArray(errors) || !errors.length) return null;
  const first = errors[0] as { message?: unknown; extensions?: { code?: unknown } } | null;
  return { message: text(first?.message, 160) || 'with no message', code: typeof first?.extensions?.code === 'string' ? first.extensions.code : '' };
}
const GRAPHQL_REFUSED = /unauthenticated|unauthori[sz]ed|forbidden|not authenticated|must be (signed|logged) in|permission|access denied/i;
const GRAPHQL_BAD_REQUEST = /graphql_validation_failed|graphql_parse_failed|bad_user_input|cannot query field|unknown (argument|field|type)|syntax error/i;

type Verdict = { ok: true } | { ok: false; why: string; doubt?: true; guessed?: true; lacks?: string[] };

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
  const error = graphqlOf(check.body) && !check.expectFields?.some((f) => /^errors\b/.test(f)) ? graphqlError(a) : null;
  if (error) {
    const said = `It answered ${a.status} with the error "${error.message}"`;
    const about = `${error.code} ${error.message}`;
    if (GRAPHQL_REFUSED.test(about)) return { ok: false, doubt: true, why: `${said}: the call needs a login or a permission Proov did not have.` };
    if (GRAPHQL_BAD_REQUEST.test(about)) return { ok: false, doubt: true, why: `${said}: the request Proov wrote may be wrong.` };
    return { ok: false, why: `${said}.` };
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
    // The same field under another path is the check guessing the answer's structure: projects[].id, not [].id.
    const elsewhere = (f: string) => {
      const field = f.replace(/\.\d+(?=\.|$)|\[\d+\]/g, '[]').replace(/^\[\]\.?/, '');
      return Object.keys(shape).some((k) => k.endsWith(`.${field}`));
    };
    if (missing.length && missing.every(elsewhere)) return { ok: false, doubt: true, guessed: true, why: `Its answer has ${missing.join(', ')} under another path: the check guessed its structure.` };
    if (missing.length) return { ok: false, why: `Its answer lacks: ${missing.join(', ')}.`, lacks: missing };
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

/** What a check reaches: on GraphQL's one address, the field it asks for. */
const endpointOf = (check: Pick<ApiCheck, 'method' | 'url' | 'body'>) => {
  const field = graphqlOf(check.body)?.fields[0];
  return `${check.method} ${new URL(check.url).pathname}${field ? ` ${field}` : ''}`;
};

/** How the finding of another account's data at what a check reaches is located. */
export const anotherAccountAt = (check: Pick<ApiCheck, 'method' | 'url' | 'body'>) => `${endpointOf(check)}:another-account`;

/** Runs one check, one call at a time. A failure is asked once more before it is reported. */
export async function runApiCheck(
  check: ApiCheck,
  o: {
    send: ApiSend;
    sendAsVisitor?: ApiSend;
    allowWrites: boolean;
    pauseMs?: number;
    otherAccounts?: string[];
    /** Bad input already sent, by endpoint and kind (a GraphQL address once, as every call goes through
     *  it): one crash is one problem, however many checks reach that endpoint. */
    triedBadInput?: Set<string>;
  },
): Promise<ApiCheckRun> {
  const write = WRITES.has(check.method);
  const steps: string[] = [];
  const candidates: DetectorCandidate[] = [];
  const pause = () => pauseBetweenCalls(o.pauseMs ?? 100);
  const line = (what: string) => steps.push(`${steps.length + 1}. ${what}`);
  if (write && !check.readOnly && !o.allowWrites) return { outcome: 'not-verified', steps, reason: `${check.method} changes data, so Proov calls it only on a test site (scan it as a test site).`, candidates };
  if (check.malformedOnly) return malformedOnly(check, o.send, steps, candidates, o.pauseMs ?? 100);

  const valid: ApiRequest = { method: check.method, url: check.url, ...(check.body ? { body: JSON.stringify(check.body) } : {}) };
  const where = whereOf(valid);
  const doc = graphqlOf(check.body);
  const endpoint = endpointOf(check);
  const curl = (req: ApiRequest, role = check.role) => curlOf(req, role);
  let outcome: ApiOutcome = 'passed';
  let reason: string | undefined;
  let lacks: ApiCheckRun['lacks'];
  let answered = false;
  let failedCurl: string | undefined;
  let refusalBroken = false;
  let answer: string | undefined;
  let answeredPage = false;
  let guessed = false;
  const crashes: ApiCrash[] = [];
  try {
    const first = await o.send(valid);
    answer = answerForReview(first.text) ?? undefined;
    answeredPage = answer === undefined && /text\/html/i.test(first.contentType);
    let verdict = judgeValid(check, first);
    answered = verdict.ok && isOk(first.status);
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
        failedCurl = curl(valid);
        refusalBroken = isOk(first.status) && !!check.expectStatus?.length && check.expectStatus.every((s) => s === 401 || s === 403);
        if (verdict.lacks) lacks = { why: verdict.why, structure: Object.keys(shapeOf(parsed(first))).slice(0, 80) };
        candidates.push({
          detector: 'api-change',
          ruleId: 'api-check-failed',
          category: refusalBroken ? 'security' : 'api',
          severity: refusalBroken ? 'S1' : 'S2',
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
      guessed = !!verdict.guessed;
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
        locator: anotherAccountAt(check),
        detail: `Signed in as ${check.role}, its answer holds "${someoneElse}", another test account. If this account may see it, mark this as not a bug.\nRequest: ${curl(valid)}`,
      });
      guessed = false;
      if (outcome === 'passed') [outcome, reason] = ['not-verified', 'Its answer holds another test account\'s data, so it cannot count as working: a person decides whether this account may see it.'];
    }

    const triedKey = (label: string) => (doc ? check.url : `${check.method} ${new URL(check.url).pathname} ${label}`);
    const badCases = badInputCases(check).filter((c) => !o.triedBadInput?.has(triedKey(c.label)));
    for (const c of badCases) o.triedBadInput?.add(triedKey(c.label));
    for (const c of badCases) {
      await pause();
      const a = await o.send(c.req);
      const internal = stackTraceIn(a.text);
      line(`With ${c.label} it answered ${a.status}`);
      if (a.status >= 500) {
        await pause();
        const again = await o.send(c.req);
        const twice = again.status >= 500;
        if (twice) {
          crashes.push({ where: c.where, label: c.label, status: a.status, url: c.req.url, curl: curl(c.req) });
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
      } else if (write && isOk(a.status) && c.label !== 'a malformed id' && !graphqlError(a)) {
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
      const refused = doc ? graphqlError(visitor) : null;
      if (isOk(visitor.status) && !refused && (known ? known === shapeKeys(visitor) : visitor.text === first.text)) {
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
    return { outcome: outcome === 'failed' ? 'failed' : 'not-verified', steps, reason: reason ?? `The call could not be made: ${(e as Error).message.split('\n')[0]}`, candidates, ...(crashes.length ? { crashes } : {}) };
  }
  return {
    outcome,
    steps,
    ...(reason ? { reason } : {}),
    candidates,
    ...(lacks ? { lacks } : {}),
    ...(answered ? { answered: true as const } : {}),
    ...(failedCurl ? { curl: failedCurl } : {}),
    ...(refusalBroken ? { refusalBroken: true as const } : {}),
    ...((outcome === 'passed' || guessed) && answer !== undefined ? { answer } : {}),
    ...(outcome === 'passed' && answeredPage ? { answeredPage: true as const } : {}),
    ...(guessed ? { guessed: true as const } : {}),
    ...(crashes.length ? { crashes } : {}),
  };
}

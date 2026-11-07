import { describe, expect, it } from 'vitest';
import { apiCheckFrom, badInputCases, curlOf, graphqlEndpoint, graphqlOutline, graphqlSweep, runApiCheck, sweepChecks, writeRefusal, type ApiAnswer, type ApiCheck, type ApiRequest } from './active.js';

const O = 'https://shop.test';
const json = (status: number, body: unknown): ApiAnswer => ({ status, contentType: 'application/json', text: JSON.stringify(body) });
const read: ApiCheck = { name: 'Read an invoice', method: 'GET', url: `${O}/api/invoices/7`, verify: 'It holds the total', role: 'admin', expectFields: ['total'] };
const write: ApiCheck = { name: 'Create an invoice', method: 'POST', url: `${O}/api/invoices`, verify: 'It is created', body: { customer: 'proov-test', total: 10 }, expectStatus: [201] };

/** A site that answers by a rule over each request, and keeps the calls it got. */
const site = (answer: (req: ApiRequest) => ApiAnswer) => {
  const calls: ApiRequest[] = [];
  return { calls, send: async (req: ApiRequest) => (calls.push(req), answer(req)) };
};
const rules = (extra: Partial<Parameters<typeof runApiCheck>[1]> = {}) => ({ allowWrites: true, pauseMs: 0, ...extra });

describe('apiCheckFrom', () => {
  const raw = { name: 'Read', method: 'get', path: '/api/x', verify: 'It answers' };

  it('takes a valid check, with the site address made whole', () => {
    expect(apiCheckFrom(raw, O, [])).toEqual({ name: 'Read', method: 'GET', url: `${O}/api/x`, verify: 'It answers' });
    expect(apiCheckFrom({ ...raw, role: 'admin', expectStatus: [200, 'x', 900], expectFields: ['total', 3] }, O, ['admin'])).toMatchObject({ role: 'admin', expectStatus: [200], expectFields: ['total'] });
  });

  it('never takes a delete, another site, or an address that logs out or removes data', () => {
    expect(apiCheckFrom({ ...raw, method: 'DELETE' }, O, [])).toBeNull();
    expect(apiCheckFrom({ ...raw, path: 'https://evil.test/api' }, O, [])).toBeNull();
    expect(apiCheckFrom({ ...raw, path: '/api/logout' }, O, [])).toBeNull();
    expect(apiCheckFrom({ ...raw, method: 'POST', path: '/api/invoices/7/cancel' }, O, [])).toBeNull();
    expect(apiCheckFrom({ ...raw, path: '' }, O, [])).toBeNull();
    expect(apiCheckFrom({ ...raw, path: '/api/x?_method=DELETE' }, O, [])).toBeNull();
    expect(apiCheckFrom({ ...raw, method: 'POST', body: { _method: 'DELETE' } }, O, [])).toBeNull();
  });

  it('drops a login the site does not have, and a body on a read', () => {
    const check = apiCheckFrom({ ...raw, role: 'ghost', body: { a: 1 } }, O, ['admin'])!;
    expect(check.role).toBeUndefined();
    expect(check.body).toBeUndefined();
  });
});

describe('badInputCases', () => {
  it('a read gets a malformed id and non-numbers, never another real id', () => {
    const cases = badInputCases({ ...read, url: `${O}/api/invoices/7?page=2&q=lantern` });
    expect(cases.map((c) => c.label)).toEqual(['a malformed id', '"page" not a number']);
    expect(cases[0]!.req.url).toBe(`${O}/api/invoices/not-a-real-id?page=2&q=lantern`);
    expect(cases[1]!.req.url).toBe(`${O}/api/invoices/7?page=not-2&q=lantern`);
  });

  it('a read with nothing to get wrong gets no bad call', () => {
    expect(badInputCases({ ...read, url: `${O}/api/invoices` })).toEqual([]);
  });

  it('a write gets an empty body, broken JSON, wrong types and a value far too long', () => {
    const cases = badInputCases(write);
    expect(cases.map((c) => c.label)).toEqual(['an empty body', 'broken JSON', '"customer" as the wrong type', '"total" as the wrong type', '"customer" far too long']);
    expect(JSON.parse(cases[2]!.req.body!)).toEqual({ customer: 12345, total: 10 });
    expect(JSON.parse(cases[3]!.req.body!)).toEqual({ customer: 'proov-test', total: 'not-a-number' });
  });
});

describe('sweepChecks', () => {
  const seen = (url: string, o: { method?: string; role?: string; hasCredential?: boolean } = {}) => ({ method: o.method ?? 'GET', url: `${O}${url}`, hasCredential: o.hasCredential ?? false, ...(o.role ? { role: o.role } : {}) });
  const base = { origin: O, seen: [], routes: [], planned: [], roles: ['admin'] };

  it('calls again what the pages called, as the same account, once per endpoint', () => {
    const checks = sweepChecks({ ...base, seen: [seen('/api/invoices/7', { role: 'admin' }), seen('/api/invoices/8', { role: 'admin' }), seen('/api/me')] });
    expect(checks.map((c) => [c.name, c.url, c.role])).toEqual([
      ['GET /api/invoices/:id', `${O}/api/invoices/7`, 'admin'],
      ['GET /api/me', `${O}/api/me`, undefined],
    ]);
  });

  it('gives a code route with an id a malformed one, never a guess at someone else’s record', () => {
    for (const route of ['GET /api/invoices/:id', 'GET /api/invoices/{id}', 'GET /api/invoices/<int:id>', 'GET /api/invoices/[id]', 'GET /api/invoices/${id}', 'GET /api/invoices/42', 'GET /api/invoices/9f8e7d6c5b4a39281706aabb']) {
      expect(sweepChecks({ ...base, routes: [route] })).toEqual([expect.objectContaining({ url: `${O}/api/invoices/not-a-real-id`, malformedOnly: true, role: 'admin' })]);
    }
    expect(sweepChecks({ ...base, routes: ['GET /api/health'] })[0]).toEqual(expect.objectContaining({ url: `${O}/api/health`, role: 'admin' }));
    // A file the code serves is no endpoint, however it is routed.
    expect(sweepChecks({ ...base, routes: ['GET /app.js', 'GET /styles.css', 'GET /logo.svg', 'GET /api/export.json'] }).map((c) => new URL(c.url).pathname)).toEqual(['/api/export.json']);
    expect(sweepChecks({ ...base, routes: ['GET /api/health'] })[0]!.malformedOnly).toBeUndefined();
  });

  it('never writes, leaves what a plan already calls, a credential in an address, other sites and risky addresses', () => {
    const planned: ApiCheck[] = [{ name: 'x', method: 'GET', url: `${O}/api/invoices/7`, verify: 'y' }];
    expect(
      sweepChecks({
        ...base,
        planned,
        seen: [seen('/api/orders', { method: 'POST' }), seen('/api/invoices/9'), seen('/api/feed?token=abc', { hasCredential: true }), { method: 'GET', url: 'https://else.test/api/x', hasCredential: false }, seen('/api/logout')],
        routes: ['POST /api/orders', 'DELETE /api/orders/:id', 'GET /api/invoices/:id', 'GET /api/items/:id/cancel'],
      }),
    ).toEqual([]);
  });

  it('prefers an address a page really called over a route with a malformed id', () => {
    expect(sweepChecks({ ...base, seen: [seen('/api/invoices/7', { role: 'admin' })], routes: ['GET /api/invoices/:id'] }).map((c) => c.url)).toEqual([`${O}/api/invoices/7`]);
  });

  it('never asks a visitor whether a public endpoint is open: the root, health and the API’s own description', () => {
    const checks = sweepChecks({ ...base, seen: [seen('/health', { role: 'admin' })], routes: ['GET /', 'GET /openapi.json', 'GET /api/swagger.json', 'GET /status'] });
    expect(checks).toHaveLength(5);
    for (const c of checks) expect(c.role, c.url).toBeUndefined();
    expect(sweepChecks({ ...base, routes: ['GET /api/healthcare/plans'] })[0]!.role).toBe('admin');
  });

  it('stays small', () => {
    const many = Array.from({ length: 30 }, (_, i) => seen(`/api/thing${i}`));
    expect(sweepChecks({ ...base, seen: many })).toHaveLength(12);
  });
});

describe('a route with an id Proov cannot know', () => {
  const check: ApiCheck = { name: 'GET /api/invoices/:id', method: 'GET', url: `${O}/api/invoices/not-a-real-id`, verify: 'It answers', malformedOnly: true };

  it('passes on any answer short of a server error', async () => {
    expect(await runApiCheck(check, { send: site(() => json(400, {})).send, ...rules() })).toEqual({ outcome: 'passed', steps: ['1. GET /api/invoices/not-a-real-id answered 400'], candidates: [] });
    expect((await runApiCheck(check, { send: site(() => json(200, {})).send, ...rules() })).outcome).toBe('passed');
  });

  it('a server error twice is a bug; once goes to review', async () => {
    const twice = await runApiCheck(check, { send: site(() => json(500, {})).send, ...rules() });
    expect(twice.outcome).toBe('failed');
    expect(twice.candidates[0]).toMatchObject({ ruleId: 'api-bad-input-server-error', reproductions: 2, title: 'GET /api/invoices/not-a-real-id answers a server error on bad input' });
    let n = 0;
    const once = await runApiCheck(check, { send: site(() => (n++ ? json(404, {}) : json(500, {}))).send, ...rules() });
    expect(once.outcome).toBe('passed');
    expect(once.candidates[0]).toMatchObject({ needsReview: true, reproductions: 1 });
  });

  it('never calls the address a visitor would, or any real record', async () => {
    const s = site(() => json(404, {}));
    const visitor = site(() => json(200, {}));
    await runApiCheck(check, { send: s.send, sendAsVisitor: visitor.send, ...rules() });
    expect(s.calls.map((c) => c.url)).toEqual([check.url]);
    expect(visitor.calls).toEqual([]);
  });
});

describe('curlOf', () => {
  it('shows the call, hides a credential in the address, and never holds a login', () => {
    expect(curlOf({ method: 'POST', url: `${O}/api/x?token=abc123456789&a=1`, body: '{"a":1}' }, 'admin')).toBe(`curl -X POST '${O}/api/x?token=redacted&a=1' -H 'content-type: application/json' -d '{"a":1}' (signed in as admin)`);
  });
});

describe('runApiCheck', () => {
  it('passes a good endpoint, which refuses bad input and a visitor', async () => {
    const s = site((req) => (req.url.endsWith('/not-a-real-id') ? json(404, { error: 'no such invoice' }) : json(200, { total: 120 })));
    const visitor = site(() => json(401, { error: 'sign in' }));
    const run = await runApiCheck(read, { send: s.send, sendAsVisitor: visitor.send, ...rules() });
    expect(run).toEqual({
      outcome: 'passed',
      steps: ['1. GET /api/invoices/7 as admin answered 200', '2. With a malformed id it answered 404', '3. With no login it answered 401'],
      candidates: [],
      answered: true,
      answer: '{"total":120}',
    });
  });

  it('a server error on bad input, twice, is a bug of its own with the request to reproduce it: the call it tested still works', async () => {
    const s = site((req) => (req.url.endsWith('/not-a-real-id') ? json(500, { error: 'boom' }) : json(200, { total: 120 })));
    const run = await runApiCheck(read, { send: s.send, ...rules() });
    expect(run.outcome).toBe('passed');
    expect(run.reason).toBeUndefined();
    expect(run.crashes).toEqual([{ where: 'GET /api/invoices/not-a-real-id', label: 'a malformed id', status: 500, url: `${O}/api/invoices/not-a-real-id`, curl: expect.stringContaining(`curl -X GET '${O}/api/invoices/not-a-real-id'`) }]);
    expect(s.calls.filter((c) => c.url.endsWith('/not-a-real-id'))).toHaveLength(2);
    expect(run.candidates).toHaveLength(1);
    expect(run.candidates[0]).toMatchObject({ ruleId: 'api-bad-input-server-error', severity: 'S2', reproductions: 2, title: 'GET /api/invoices/not-a-real-id answers a server error on bad input' });
    expect(run.candidates[0]!.needsReview).toBeUndefined();
    expect(run.candidates[0]!.detail).toContain(`curl -X GET '${O}/api/invoices/not-a-real-id'`);
  });

  it('names the endpoint the same whatever values the check used, so one crash is one finding', async () => {
    const s = site((req) => (req.url.includes('limit=not-') ? json(500, {}) : json(200, { total: 1 })));
    const one = await runApiCheck({ ...read, url: `${O}/api/invoices?limit=2&offset=1` }, { send: s.send, ...rules() });
    const two = await runApiCheck({ ...read, url: `${O}/api/invoices?limit=1000` }, { send: s.send, ...rules() });
    const bad = (r: typeof one) => r.candidates.find((c) => c.ruleId === 'api-bad-input-server-error')!;
    expect(bad(one).title).toBe('GET /api/invoices?limit=… answers a server error on bad input');
    expect(bad(two).title).toBe(bad(one).title);
    expect(bad(two).locator).toBe(bad(one).locator);
    expect(bad(one).detail).toContain('limit=not-2');
  });

  it('a server error once on bad input goes to review, not a bug', async () => {
    let n = 0;
    const s = site((req) => (req.url.endsWith('/not-a-real-id') ? (n++ ? json(404, {}) : json(500, {})) : json(200, { total: 1 })));
    const run = await runApiCheck(read, { send: s.send, ...rules() });
    expect(run.outcome).toBe('passed');
    expect(run.candidates[0]).toMatchObject({ ruleId: 'api-bad-input-server-error', reproductions: 1, needsReview: true });
  });

  it('a stack trace in an error answer is reported even with a 4xx', async () => {
    const trace = 'TypeError: x is not a function\n    at handler (/srv/app/api.js:10:5)\n    at next (/srv/app/router.js:2:1)';
    const s = site((req) => (req.url.endsWith('/not-a-real-id') ? { status: 400, contentType: 'text/plain', text: trace } : json(200, { total: 1 })));
    const run = await runApiCheck(read, { send: s.send, ...rules() });
    expect(run.candidates.map((c) => c.ruleId)).toEqual(['api-error-details']);
  });

  it('a valid call that breaks twice fails; one that breaks once is not verified', async () => {
    const broken = site(() => json(500, {}));
    const failed = await runApiCheck({ ...read, url: `${O}/api/invoices` }, { send: broken.send, ...rules() });
    expect(failed.outcome).toBe('failed');
    expect(failed.reason).toBe('It answered 500, a server error.');
    expect(failed.candidates[0]).toMatchObject({ ruleId: 'api-check-failed', title: 'The API does not do what the change promised: Read an invoice' });

    let n = 0;
    const flaky = site(() => (n++ ? json(200, { total: 1 }) : json(500, {})));
    const once = await runApiCheck({ ...read, url: `${O}/api/invoices` }, { send: flaky.send, ...rules() });
    expect(once.outcome).toBe('not-verified');
    expect(once.reason).toMatch(/failed once, then worked/);
    expect(once.candidates).toEqual([]);
  });

  it('an answer without a promised field or status fails', async () => {
    const noField = await runApiCheck({ ...read, url: `${O}/api/invoices` }, { send: site(() => json(200, { id: 1 })).send, ...rules() });
    expect(noField.outcome).toBe('failed');
    expect(noField.reason).toBe('Its answer lacks: total.');
    const wrongStatus = await runApiCheck({ ...write, body: {} }, { send: site(() => json(200, {})).send, ...rules() });
    expect(wrongStatus.reason).toBe('It answered 200, not 201.');
  });

  it('a list item’s field counts however a model writes it', async () => {
    const s = site(() => json(200, { tasks: [{ id: 1, name: 'a' }] }));
    const run = await runApiCheck({ ...read, url: `${O}/api/tasks`, expectFields: ['tasks.0.id', 'tasks[0].name', 'tasks[].id'] }, { send: s.send, ...rules() });
    expect(run.outcome).toBe('passed');
    const lacking = await runApiCheck({ ...read, url: `${O}/api/tasks`, expectFields: ['tasks.0.priority'] }, { send: s.send, ...rules() });
    expect(lacking.reason).toBe('Its answer lacks: tasks.0.priority.');
  });

  it('a valid call whose answer shows the inside is reported, whatever its status', async () => {
    const trace = 'Error: connect ECONNREFUSED 10.0.0.5:4000\n    at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1636:16)';
    const run = await runApiCheck({ ...read, url: `${O}/api/reports` }, { send: site(() => ({ status: 502, contentType: 'text/plain', text: trace })).send, ...rules() });
    expect(run.candidates.map((c) => [c.ruleId, c.title])).toContainEqual(['api-error-details', 'API error answer shows internal details: GET /api/reports']);
  });

  it('an answer holding another test account’s name goes to review', async () => {
    const me: ApiCheck = { name: 'Me', method: 'GET', url: `${O}/api/me`, verify: 'It answers', role: 'yusuf' };
    const s = site(() => json(200, { email: 'dana@harbor.test' }));
    const run = await runApiCheck(me, { send: s.send, otherAccounts: ['dana@harbor.test'], ...rules() });
    expect(run.candidates[0]).toMatchObject({ ruleId: 'api-other-account-data', severity: 'S1', needsReview: true, title: "GET /api/me shows another account's data" });
    const own = await runApiCheck(me, { send: site(() => json(200, { email: 'yusuf@harbor.test' })).send, otherAccounts: ['dana@harbor.test'], ...rules() });
    expect(own.candidates).toEqual([]);
  });

  it('a nested field counts, by its path or its parent', async () => {
    const s = site(() => json(200, { items: [{ price: 1 }], total: { amount: 2 } }));
    const run = await runApiCheck({ ...read, url: `${O}/api/invoices`, expectFields: ['items[].price', 'items', 'total'] }, { send: s.send, ...rules() });
    expect(run.outcome).toBe('passed');
  });

  it('what may be Proov\'s own mistake is not verified, never a bug', async () => {
    for (const [status, why] of [
      [401, /needs a login/],
      [403, /needs a login/],
      [404, /wrong address/],
      [405, /wrong address/],
      [302, /a redirect/],
      [400, /may be wrong/],
    ] as const) {
      const run = await runApiCheck({ ...read, url: `${O}/api/invoices` }, { send: site(() => json(status, {})).send, ...rules() });
      expect(run.outcome, String(status)).toBe('not-verified');
      expect(run.reason, String(status)).toMatch(why);
      expect(run.candidates, String(status)).toEqual([]);
    }
  });

  it('a write is never sent unless writes are allowed', async () => {
    const s = site(() => json(201, {}));
    const run = await runApiCheck(write, { send: s.send, allowWrites: false, pauseMs: 0 });
    expect(s.calls).toEqual([]);
    expect(run).toMatchObject({ outcome: 'not-verified', steps: [] });
    expect(run.reason).toMatch(/only on a test site/);
  });

  it('on a test site, bad input the server accepts goes to review', async () => {
    const s = site(() => json(201, { id: 1 }));
    const run = await runApiCheck(write, { send: s.send, ...rules() });
    expect(run.outcome).toBe('passed');
    expect(run.candidates.map((c) => [c.ruleId, c.needsReview])).toEqual(Array(5).fill(['api-accepts-bad-input', true]));
  });

  it('a signed-in answer a visitor also gets goes to review; a different answer does not', async () => {
    const open = await runApiCheck({ ...read, url: `${O}/api/invoices` }, { send: site(() => json(200, { total: 1 })).send, sendAsVisitor: site(() => json(200, { total: 2 })).send, ...rules() });
    expect(open.candidates).toHaveLength(1);
    expect(open.candidates[0]).toMatchObject({ ruleId: 'api-open-without-login', needsReview: true, title: 'GET /api/invoices answers without a login' });
    const publicView = await runApiCheck({ ...read, url: `${O}/api/invoices` }, { send: site(() => json(200, { total: 1, secret: 2 })).send, sendAsVisitor: site(() => json(200, { message: 'public' })).send, ...rules() });
    expect(publicView.candidates).toEqual([]);
  });

  it('a call that cannot be made is not verified, with the reason', async () => {
    const run = await runApiCheck(read, { send: () => Promise.reject(new Error('net::ERR_CONNECTION_REFUSED\nmore')), ...rules() });
    expect(run).toMatchObject({ outcome: 'not-verified', reason: 'The call could not be made: net::ERR_CONNECTION_REFUSED' });
  });
});

describe('GraphQL', () => {
  const G = `${O}/graphql`;
  const gql: ApiCheck = { name: 'List invoices', method: 'POST', url: G, body: { query: '{ invoices { id } }' }, verify: 'It lists them', role: 'API token', readOnly: true };
  const refused = json(200, { errors: [{ message: 'You must be signed in', extensions: { code: 'UNAUTHENTICATED' } }], data: { invoices: null } });
  const listed = json(200, { data: { invoices: [{ id: 1 }] } });

  it('a query is a read, wherever writes are refused; a mutation is a write, and one that deletes is never written', () => {
    const raw = { name: 'A', method: 'POST', path: '/graphql', verify: 'It answers' };
    expect(apiCheckFrom({ ...raw, body: { query: '{ invoices { id } }' } }, O, [])).toMatchObject({ readOnly: true });
    expect(apiCheckFrom({ ...raw, body: { query: 'query List { invoices { id } }' } }, O, [])).toMatchObject({ readOnly: true });
    expect(apiCheckFrom({ ...raw, body: { query: 'mutation { addInvoice(title: "proov-test") { id } }' } }, O, [])).not.toHaveProperty('readOnly');
    expect(apiCheckFrom({ ...raw, body: { query: 'query A { a } mutation B { addB { id } }' } }, O, [])).toBeNull();
    expect(apiCheckFrom({ ...raw, body: { query: 'mutation { invoiceDelete(id: 1) { id } }' } }, O, [])).toBeNull();
    expect(apiCheckFrom({ ...raw, body: { query: 'mutation { signOut { ok } }' } }, O, [])).toBeNull();
  });

  it('a body that only has a field called query is not GraphQL, and stays a write', () => {
    expect(apiCheckFrom({ name: 'Search', method: 'POST', path: '/search', verify: 'It answers', body: { query: 'shoes' } }, O, [])).not.toHaveProperty('readOnly');
    expect(apiCheckFrom({ name: 'Note', method: 'POST', path: '/graphql-notes', verify: 'It answers', body: { query: '{ a }' } }, O, [])).not.toHaveProperty('readOnly');
  });

  it('runs a query on a site that takes no writes, and refuses a mutation there', async () => {
    const s = site(() => listed);
    expect((await runApiCheck(gql, { ...rules({ allowWrites: false }), send: s.send })).outcome).toBe('passed');
    const mutation: ApiCheck = { ...gql, body: { query: 'mutation { addInvoice { id } }' } };
    delete mutation.readOnly;
    const s2 = site(() => listed);
    expect((await runApiCheck(mutation, { ...rules({ allowWrites: false }), send: s2.send })).outcome).toBe('not-verified');
    expect(s2.calls).toEqual([]);
  });

  it('a crash that answers 200 is a failure', async () => {
    const crash = json(200, { errors: [{ message: "Cannot read properties of undefined (reading 'toUpperCase')", extensions: { code: 'INTERNAL_SERVER_ERROR' } }], data: { invoices: null } });
    const r = await runApiCheck(gql, { ...rules(), send: site((q) => (q.body === JSON.stringify(gql.body) ? crash : json(400, {}))).send });
    expect(r.outcome).toBe('failed');
    expect(r.reason).toContain('toUpperCase');
    expect(r.candidates.map((c) => c.ruleId)).toContain('api-check-failed');
  });

  it('being refused, or a query Proov wrote wrongly, is not a bug in the site', async () => {
    const r = await runApiCheck(gql, { ...rules(), send: site(() => refused).send });
    expect(r).toMatchObject({ outcome: 'not-verified', candidates: [] });
    expect(r.reason).toContain('needs a login');
    const wrong = await runApiCheck(gql, { ...rules(), send: site(() => json(200, { errors: [{ message: 'Cannot query field "nope"' }] })).send });
    expect(wrong).toMatchObject({ outcome: 'not-verified', candidates: [] });
    expect(wrong.reason).toContain('request Proov wrote');
  });

  it('a call that must be refused passes on its errors, and fails when the data comes back', async () => {
    const mustRefuse: ApiCheck = { ...gql, expectStatus: [200], expectFields: ['errors'] };
    delete mustRefuse.role;
    expect((await runApiCheck(mustRefuse, { ...rules(), send: site((q) => (q.body === JSON.stringify(gql.body) ? refused : json(400, {}))).send })).outcome).toBe('passed');
    const open = await runApiCheck(mustRefuse, { ...rules(), send: site((q) => (q.body === JSON.stringify(gql.body) ? listed : json(400, {}))).send });
    expect(open).toMatchObject({ outcome: 'failed', reason: 'Its answer lacks: errors.' });
  });

  it('a visitor refused with errors is refused; the same data for a visitor is named by its field', async () => {
    const closed = await runApiCheck(gql, { ...rules(), send: site((q) => (q.body === JSON.stringify(gql.body) ? listed : json(400, {}))).send, sendAsVisitor: site(() => refused).send });
    expect(closed.candidates).toEqual([]);
    const open = await runApiCheck(gql, { ...rules(), send: site((q) => (q.body === JSON.stringify(gql.body) ? listed : json(400, {}))).send, sendAsVisitor: site(() => listed).send });
    expect(open.candidates[0]).toMatchObject({ ruleId: 'api-open-without-login', title: 'POST /graphql invoices answers without a login' });
  });

  it('tries bad input once per address, and a 200 with errors is the server refusing it', async () => {
    expect(badInputCases(gql).map((c) => c.label)).toEqual(['an empty body', 'broken JSON', 'a broken query']);
    const tried = new Set<string>();
    const s = site((q) => (q.body === JSON.stringify(gql.body) ? listed : json(200, { errors: [{ message: 'Syntax error' }] })));
    const first = await runApiCheck(gql, { ...rules({ triedBadInput: tried }), send: s.send });
    expect(first.candidates).toEqual([]);
    expect(s.calls).toHaveLength(4);
    await runApiCheck(gql, { ...rules({ triedBadInput: tried }), send: s.send });
    expect(s.calls).toHaveLength(5);
  });

  const leaf = (name: string) => ({ name, args: [], type: { kind: 'SCALAR', name: 'String' } });
  const schema = {
    data: {
      __schema: {
        queryType: { name: 'Query' },
        types: [
          {
            name: 'Query',
            fields: [
              { name: 'invoices', args: [{ type: { kind: 'SCALAR' }, defaultValue: null }], type: { kind: 'LIST', ofType: { kind: 'NON_NULL', ofType: { kind: 'OBJECT', name: 'Invoice' } } } },
              { name: 'invoice', args: [{ type: { kind: 'NON_NULL' }, defaultValue: null }], type: { kind: 'OBJECT', name: 'Invoice' } },
              { name: 'version', args: [], type: { kind: 'SCALAR', name: 'String' } },
              { name: 'nested', args: [], type: { kind: 'OBJECT', name: 'OnlyObjects' } },
              { name: 'bad name{', args: [], type: { kind: 'SCALAR', name: 'String' } },
            ],
          },
          { name: 'Invoice', fields: [leaf('id'), leaf('title'), { name: 'owner', args: [], type: { kind: 'OBJECT', name: 'Me' } }, { name: 'total', args: [{ type: { kind: 'NON_NULL' } }], type: { kind: 'SCALAR', name: 'Int' } }] },
          { name: 'OnlyObjects', fields: [{ name: 'owner', args: [], type: { kind: 'OBJECT', name: 'Me' } }] },
        ],
      },
    },
  };

  it('asks plainly for each read the schema lists that needs no value', () => {
    const checks = graphqlSweep({ url: G, answer: JSON.stringify(schema), role: 'API token', planned: [] });
    expect(checks.map((c) => c.body)).toEqual([{ query: 'query { invoices { id title } }' }, { query: 'query { version }' }]);
    expect(checks[0]).toMatchObject({ method: 'POST', url: G, role: 'API token', readOnly: true });
  });

  it('a planned call with arguments does not stand for the plain one; a plain one does', () => {
    const withArgs = graphqlSweep({ url: G, answer: JSON.stringify(schema), planned: [{ ...gql, body: { query: '{ invoices(status: "paid") { id } }' } }] });
    expect(withArgs.map((c) => c.name)).toEqual(['GraphQL invoices', 'GraphQL version']);
    const plain = graphqlSweep({ url: G, answer: JSON.stringify(schema), planned: [gql] });
    expect(plain.map((c) => c.name)).toEqual(['GraphQL version']);
  });

  it('a schema it will not give is no calls', () => {
    expect(graphqlSweep({ url: G, answer: 'not json', planned: [] })).toEqual([]);
    expect(graphqlSweep({ url: G, answer: JSON.stringify({ errors: [{ message: 'introspection is off' }] }), planned: [] })).toEqual([]);
  });

  it('finds the address, on this site only', () => {
    expect(graphqlEndpoint([`${O}/api/x`, `${O}/api/graphql?op=a`], O)).toBe(`${O}/api/graphql`);
    expect(graphqlEndpoint(['https://elsewhere.test/graphql', 'not a url'], O)).toBeNull();
    // Asking what it can read is a POST: an address no write may reach is never asked.
    expect(graphqlEndpoint([`${O}/api/orders/graphql`], O)).toBeNull();
    expect(graphqlEndpoint([`${O}/api/orders/graphql`, `${O}/graphql`], O)).toBe(`${O}/graphql`);
  });

  it('the sweep does not call it with GET, and a visitor being refused elsewhere is a fine answer', async () => {
    const out = sweepChecks({ origin: O, seen: [{ method: 'GET', url: G, hasCredential: false }, { method: 'GET', url: `${O}/api/me`, hasCredential: false }], routes: ['GET /graphql'], planned: [], roles: [] });
    expect(out.map((c) => c.name)).toEqual(['GET /api/me']);
    expect(sweepChecks({ origin: O, seen: [], routes: ['GET /graphql?query=mutation%7Bx%7D'], planned: [], roles: [] })).toEqual([]);
    expect((await runApiCheck(out[0]!, { ...rules(), send: site(() => json(401, { error: 'sign in' })).send })).outcome).toBe('passed');
  });
});

describe('a field a check did not find', () => {
  const list: ApiCheck = { name: 'List', method: 'GET', url: `${O}/api/projects`, verify: 'It lists them', expectFields: ['[].id', '[].name'] };
  const answer = json(200, { projects: [{ id: 1, name: 'A', owner: null }] });

  it('under another path, is the check guessing the structure: not a bug', async () => {
    const r = await runApiCheck(list, { ...rules(), send: site(() => answer).send });
    expect(r).toMatchObject({ outcome: 'not-verified', candidates: [] });
    expect(r.reason).toContain('guessed its structure');
    expect(r.lacks).toBeUndefined();
  });

  it('nowhere in the answer, is a failure, with the structure for a second look and never a value', async () => {
    const r = await runApiCheck({ ...list, expectFields: ['projects[].priority'] }, { ...rules(), send: site(() => answer).send });
    expect(r.outcome).toBe('failed');
    expect(r.lacks?.why).toBe('Its answer lacks: projects[].priority.');
    expect(r.lacks?.structure).toContain('projects[].id');
    expect(JSON.stringify(r.lacks)).not.toContain('"A"');
  });

  it('a value of a nested record that is empty is a failure, though the same word is used elsewhere', async () => {
    const one = json(200, { project: { id: 2, name: 'Mobile', owner: null } });
    const r = await runApiCheck({ ...list, url: `${O}/api/projects/2`, expectFields: ['project.owner.name'] }, { ...rules(), send: site((q) => (q.url.endsWith('/2') ? one : json(404, {}))).send });
    expect(r).toMatchObject({ outcome: 'failed', reason: 'Its answer lacks: project.owner.name.' });
  });
});

describe('what a GraphQL API lists, for the planner', () => {
  const leaf = (name: string) => ({ name, args: [], type: { kind: 'NON_NULL', ofType: { kind: 'SCALAR', name: 'String' } } });
  const schema = {
    queryType: { name: 'Query' },
    mutationType: { name: 'Mutation' },
    types: [
      { name: 'Query', fields: [{ name: 'invoice', args: [{ name: 'id', type: { kind: 'NON_NULL' }, defaultValue: null }, { name: 'limit', type: { kind: 'NON_NULL' }, defaultValue: '20' }, { name: 'x y', type: { kind: 'SCALAR' } }], type: { kind: 'OBJECT', name: 'Invoice' } }, { name: 'version', args: [], type: { kind: 'SCALAR', name: 'String' } }] },
      { name: 'Mutation', fields: [{ name: 'addInvoice', args: [{ name: 'title', type: { kind: 'NON_NULL' }, defaultValue: null }], type: { kind: 'OBJECT', name: 'Invoice' } }] },
      { name: 'Invoice', fields: [leaf('id'), leaf('title')] },
    ],
  };

  it('one operation a line, what it needs marked, what it answers named', () => {
    expect(graphqlOutline(JSON.stringify({ data: { __schema: schema } }))).toEqual(['query invoice(id!, limit) { id title }', 'query version', 'mutation addInvoice(title!) { id title }']);
  });

  it('nothing from an API that will not say', () => {
    expect(graphqlOutline('not json')).toEqual([]);
    expect(graphqlOutline(JSON.stringify({ errors: [{ message: 'off' }] }))).toEqual([]);
  });
});

describe('what is never taken for a GraphQL read, and what is never sent', () => {
  const raw = (query: string, more: Record<string, unknown> = {}, path = '/graphql') => apiCheckFrom({ name: 'A', method: 'POST', path, verify: 'It answers', body: { query, ...more } }, O, []);
  const refused = (body: Record<string, unknown>, path = '/graphql', method = 'POST') => apiCheckFrom({ name: 'A', method, path, verify: 'It answers', ...(method === 'POST' ? { body } : {}) }, O, []) === null;

  it('an ordinary edit is a write, whatever comes before it; only a query is a read', () => {
    expect(raw('#x\nmutation { addInvoice { id } }')).not.toBeNull();
    expect(raw('#x\nmutation { addInvoice { id } }')).not.toHaveProperty('readOnly');
    expect(raw(',mutation { update_invoice { id } }')).not.toHaveProperty('readOnly');
    expect(raw('fragment F on X { a } mutation { addInvoice { ...F } }')).not.toHaveProperty('readOnly');
    expect(raw('fragment F on X { a } query { invoices { ...F } }')).toMatchObject({ readOnly: true });
  });

  it('a write beside a read, however it is hidden, is no read', () => {
    expect(raw('query { a(x: "#") } mutation { addInvoice { id } }')).toBeNull();
    expect(raw('query R { a(x: """\\""" """) } mutation W { deleteUser(id:1){id} } # """ }', { operationName: 'W' })).toBeNull();
    expect(raw('query R { a } mutation W { addInvoice { id } }', { operationName: 'R' })).toBeNull();
  });

  it('only a write named as an ordinary edit is sent, by its real name, however it is dressed', () => {
    for (const op of ['deleteUser', 'createUser', 'createOrder', 'logOff', 'signOut', 'placeOrder', 'addMember', 'setPassword', 'subscribeToPlan', 'makePayment', 'customerCreate', 'endSession', 'eraseUser', 'runReport']) expect(raw(`mutation { ${op} { id } }`), op).toBeNull();
    expect(raw('#x\nmutation { deleteUser(id: 1) { id } }')).toBeNull();
    expect(raw('# comment\nmutation { deleteUser(id: 1) { id } } # end')).toBeNull();
    expect(raw('mutation { safe: deleteUser(id: 1) { id } }')).toBeNull();
    expect(raw('fragment F on Mutation { deleteUser { id } } mutation { ...F }')).toBeNull();
    expect(raw('mutation { addInvoice { id } deleteUser { id } }')).toBeNull();
    expect(raw('subscription { onInvoice { id } }')).toBeNull();
    expect(raw('mutation { addInvoice(title: "delete me") { id } }')).not.toBeNull();
    expect(raw('mutation { AddInvoice { id } }')).not.toBeNull();
    for (const op of ['posts', 'settings', 'tags', 'addresses', 'updates', 'createdAt']) expect(raw(`mutation { ${op} { id } }`), op).toBeNull();
    expect(raw('mutation { post { delete(id: 1) { id } } }')).toBeNull();
    expect(raw('mutation { add_invoice { id paymentStatus } }')).not.toBeNull();
  });

  it('a document anywhere in the request counts, at any address', () => {
    expect(refused({ QUERY: 'mutation { deleteUser { id } }' })).toBe(true);
    expect(refused({ query: ['mutation { deleteUser { id } }'] })).toBe(true);
    expect(refused({ query: ',mutation{deleteUser{id}}' }, '/query')).toBe(true);
    expect(refused({ input: { doc: 'mutation { deleteUser { id } }' } }, '/run')).toBe(true);
    expect(refused({ query: 'shoes' }, '/search')).toBe(false);
  });

  it('at a GraphQL address, what Proov cannot read is not sent', () => {
    expect(raw('not a document')).toBeNull();
    expect(raw('{}')).toBeNull();
    expect(raw('fragment F on X { a }')).toBeNull();
    expect(refused({ query: 5 })).toBe(true);
    expect(refused({ variables: {} })).toBe(true);
  });

  it('a document in the address counts, however it is written', () => {
    for (const path of ['/graphql?query=mutation{updateUser(id:1){id}}', '/graphql?query=mutation%7BdeleteUser%7Bid%7D%7D', '/graphql?x="&query=mutation{deleteUser(id:1){id}}', '/graphql?query=%23x%0Amutation{deleteUser{id}}', '/graphql?query=%6Dutation{deleteUser{id}}&z=%ZZ', '/graphql?query=not-a-document']) {
      expect(refused({}, path, 'GET'), path).toBe(true);
    }
    expect(refused({}, '/graphql?query=%7B%20invoices%20%7B%20id%20%7D%20%7D', 'GET')).toBe(false);
    expect(refused({}, '/graphql?extensions=%7B%22persistedQuery%22%3A%7B%7D%7D', 'GET')).toBe(true);
    expect(apiCheckFrom({ name: 'A', method: 'POST', path: '/graphql?debug=1', verify: 'It answers', body: { query: '{ a }' } }, O, [])).not.toHaveProperty('readOnly');
    expect(raw('{ a }', { extensions: { persistedQuery: { sha256Hash: 'x' } } })).not.toHaveProperty('readOnly');
    expect(raw('{ a }', { variables: { a: 1 }, operationName: 'A' })).toMatchObject({ readOnly: true });
  });

  it('a word in a string or a comment does not make a read an action; an action under a query is one', () => {
    expect(raw('{ invoices(status: "deleted") { id } }')).toMatchObject({ readOnly: true });
    expect(raw('# delete nothing\n{ invoices { id } }')).toMatchObject({ readOnly: true });
    expect(raw('{ orders { id canceledAt paymentStatus } }')).toMatchObject({ readOnly: true });
    expect(raw('{ logout { ok } }')).toBeNull();
    expect(raw('{ invoices { id } deleteAll { ok } }')).toBeNull();
    expect(raw('{ ...F } fragment F on Query { logout { ok } }')).toBeNull();
  });

  it('an address that only looks like one is not a GraphQL address', () => {
    expect(raw('{ a }', {}, '/api/gql/x')).not.toHaveProperty('readOnly');
    expect(raw('{ a }', {}, '/api/graphql')).toMatchObject({ readOnly: true });
  });

  it('a read named as a write is no read, and a thing with a short name still is', () => {
    for (const op of ['placeOrder', 'createUser', 'sendInvoice', 'submitForm', 'AddInvoice']) expect(raw(`query { ${op} { id } }`), op).toBeNull();
    for (const op of ['post', 'tag', 'settings', 'order', 'invoices', 'me']) expect(raw(`query { ${op} { id } }`), op).toMatchObject({ readOnly: true });
    for (const op of ['addTeamMember', 'createAdminUser', 'createUserAccount']) expect(raw(`mutation { ${op} { id } }`), op).toBeNull();
    expect(raw('mutation { updateUser { id } }')).not.toBeNull();
  });

  it('a REST write that orders, pays or makes an account is never sent, whatever a plan says', () => {
    for (const [m, p] of [['POST', '/api/orders'], ['PATCH', '/api/orders/7'], ['POST', '/checkout'], ['PUT', '/api/payments/1'], ['POST', '/api/users'], ['POST', '/register'], ['POST', '/api/subscriptions']] as const) expect(writeRefusal(m, p), `${m} ${p}`).not.toBeNull();
    for (const [m, p] of [['GET', '/api/orders'], ['PATCH', '/api/users/7'], ['POST', '/api/invoices'], ['POST', '/api/reorder-items'], ['POST', '/contacts/1'], ['POST', '/api/border-styles'], ['PATCH', '/api/user-settings'], ['POST', '/api/user-settings']] as const) expect(writeRefusal(m, p), `${m} ${p}`).toBeNull();
  });

  it('a refused write stays refused however its address is written', () => {
    const orders = ['/API/ORDERS', '/api/orders/', '/api/%6Frders', '/api/order%73', '/api/%256Frders', '/api/orders%2F7', '/api/orders;x=1', '/api/orders.json', '/api/orders?x=1', '/api/place-order', '/api/create_order', '/api/placeOrder', '/api/x/..%2Forders'];
    for (const p of orders) expect(writeRefusal('POST', p), p).toMatch(/place an order/);
    const accounts = ['/api/Users', '/api/users/', '/api/users.json', '/api/users;x=1', '/api/%75sers', '/api/sign_up', '/api/signUp', '/api/create-user'];
    for (const p of accounts) expect(writeRefusal('POST', p), p).toMatch(/make an account/);
    expect(writeRefusal('POST', '/api/%zz')).toMatch(/cannot read/);
    expect(writeRefusal('PATCH', '/api/users.json/7')).toBeNull();
  });

  it('the sweep leaves out a read named as an action', () => {
    const schema = { data: { __schema: { queryType: { name: 'Query' }, types: [{ name: 'Query', fields: [{ name: 'logout', args: [], type: { kind: 'SCALAR', name: 'Boolean' } }, { name: 'version', args: [], type: { kind: 'SCALAR', name: 'String' } }] }] } } };
    expect(graphqlSweep({ url: `${O}/graphql`, answer: JSON.stringify(schema), planned: [] }).map((c) => c.name)).toEqual(['GraphQL version']);
  });

  it('says when a call really answered: a refusal proves nothing about the API working', async () => {
    const list: ApiCheck = { name: 'List', method: 'GET', url: `${O}/api/me`, verify: 'It answers', expectStatus: [200, 401] };
    expect((await runApiCheck(list, { ...rules(), send: site(() => json(401, {})).send })).answered).toBeUndefined();
    expect((await runApiCheck(list, { ...rules(), send: site(() => json(200, {})).send })).answered).toBe(true);
  });
});

describe('what a check says is what it promised', () => {
  it('one endpoint gets each bad input once, however many checks reach it', async () => {
    const tried = new Set<string>();
    const s = site((req) => (req.url.endsWith('/not-a-real-id') ? json(500, {}) : json(200, { total: 1 })));
    const first = await runApiCheck(read, { send: s.send, triedBadInput: tried, ...rules() });
    const again = await runApiCheck({ ...read, name: 'Read it once more', verify: 'It still holds the total' }, { send: s.send, triedBadInput: tried, ...rules() });
    expect(first.crashes).toHaveLength(1);
    expect(again.crashes).toBeUndefined();
    expect(s.calls.filter((c) => c.url.endsWith('/not-a-real-id'))).toHaveLength(2);
  });

  it('an answer that holds another test account cannot count as working, and is reported', async () => {
    const run = await runApiCheck(read, { send: site(() => json(200, { total: 1, name: 'Dana Haddad' })).send, otherAccounts: ['Dana Haddad'], ...rules() });
    expect(run.outcome).toBe('not-verified');
    expect(run.reason).toMatch(/another test account/);
    expect(run.reason).not.toContain('Dana');
    expect(run.candidates[0]).toMatchObject({ ruleId: 'api-other-account-data', severity: 'S1' });
    expect(run.answer).toBeUndefined();
  });

  it('answering someone it promised to refuse is the worst kind, with the request', async () => {
    const check: ApiCheck = { name: 'Settings refused for an agent', method: 'GET', url: `${O}/api/settings`, role: 'agent', verify: 'It refuses an agent', expectStatus: [403] };
    const run = await runApiCheck(check, { send: site(() => json(200, { secret: 1 })).send, ...rules() });
    expect(run).toMatchObject({ outcome: 'failed', refusalBroken: true, curl: expect.stringContaining(`curl -X GET '${O}/api/settings'`) });
    expect(run.candidates[0]).toMatchObject({ ruleId: 'api-check-failed', severity: 'S1', category: 'security' });
  });

  it('a refusal it promised and got is no problem; another wrong status is not called a broken refusal', async () => {
    const check: ApiCheck = { name: 'Refused', method: 'GET', url: `${O}/api/settings`, verify: 'It refuses', expectStatus: [403] };
    expect(await runApiCheck(check, { send: site(() => json(403, {})).send, ...rules() })).toMatchObject({ outcome: 'passed' });
    const created: ApiCheck = { ...check, expectStatus: [201] };
    const run = await runApiCheck(created, { send: site(() => json(200, {})).send, ...rules() });
    expect(run.outcome).toBe('failed');
    expect(run.refusalBroken).toBeUndefined();
    expect(run.candidates[0]).toMatchObject({ severity: 'S2', category: 'api' });
  });

  it('what it hands over has no secret or credential field, and is only ever JSON', async () => {
    const body = { total: 1, password: 'hunter2', api_key: 'k-1', secretKey: 'k-2', Authorization: 'Bearer opaque', 'access-token': 'k-3', accessToken: 'k-4', nested: [{ client_secret: 's-1', name: 'Sara', token: 't-1' }], data: JSON.stringify({ password: 'inner-1', name: 'Mona', more: { apiKey: 'inner-2' } }) };
    const run = await runApiCheck(read, { send: site(() => json(200, body)).send, ...rules() });
    expect(run.answer).not.toMatch(/hunter2|k-1|k-2|k-3|k-4|opaque|s-1|t-1|inner-1|inner-2/);
    expect(run.answer).toContain('Sara');
    expect(run.answer).toContain('Mona');
    expect(run.answer).toContain('"total":1');
    // Whatever shape the answer has: a list at the top, a string that only looks like JSON.
    const list = await runApiCheck({ ...read, expectFields: [] }, { send: site(() => json(200, [{ password: 'hunter2' }, { note: '{not json' }])).send, ...rules() });
    expect(JSON.parse(list.answer!)).toEqual([{ password: '[HIDDEN]' }, { note: '{not json' }]);
    const html = await runApiCheck({ ...read, expectFields: [] }, { send: site(() => ({ status: 200, contentType: 'text/html', text: '<h1>page</h1>' })).send, ...rules() });
    expect(html.outcome).toBe('passed');
    expect(html.answer).toBeUndefined();
    expect(html.answeredPage).toBe(true);
    const plain = await runApiCheck({ ...read, expectFields: [] }, { send: site(() => ({ status: 200, contentType: 'text/plain', text: 'k=v' })).send, ...rules() });
    expect(plain.answer).toBeUndefined();
    expect(plain.answeredPage).toBeUndefined();
  });

  it('fields under another path are only a guess, and that is said, unless the answer holds another account', async () => {
    const guess = { ...read, expectFields: ['[].total'] };
    const run = await runApiCheck(guess, { send: site(() => json(200, { items: [{ total: 1 }] })).send, ...rules() });
    expect(run).toMatchObject({ outcome: 'not-verified', guessed: true, answer: '{"items":[{"total":1}]}' });
    const lost = await runApiCheck({ ...read, expectFields: ['nothing'] }, { send: site(() => json(200, { items: [] })).send, ...rules() });
    expect(lost.guessed).toBeUndefined();
    const someoneElse = await runApiCheck(guess, { send: site(() => json(200, { items: [{ total: 1, name: 'Dana Haddad' }] })).send, otherAccounts: ['Dana Haddad'], ...rules() });
    expect(someoneElse.guessed).toBeUndefined();
    expect(someoneElse.answer).toBeUndefined();
  });

  it('only a call that passed hands over what it answered', async () => {
    expect((await runApiCheck(read, { send: site(() => json(200, { total: 1 })).send, ...rules() })).answer).toBe('{"total":1}');
    expect((await runApiCheck(read, { send: site(() => json(500, {})).send, ...rules() })).answer).toBeUndefined();
  });
});

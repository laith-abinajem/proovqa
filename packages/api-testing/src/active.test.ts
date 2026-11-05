import { describe, expect, it } from 'vitest';
import { apiCheckFrom, badInputCases, curlOf, runApiCheck, sweepChecks, type ApiAnswer, type ApiCheck, type ApiRequest } from './active.js';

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
    });
  });

  it('a server error on bad input, twice, is a bug with the request to reproduce it', async () => {
    const s = site((req) => (req.url.endsWith('/not-a-real-id') ? json(500, { error: 'boom' }) : json(200, { total: 120 })));
    const run = await runApiCheck(read, { send: s.send, ...rules() });
    expect(run.outcome).toBe('failed');
    expect(run.reason).toMatch(/With a malformed id it answered 500, a server error, twice/);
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

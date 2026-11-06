// End to end (needs Chromium): a GraphQL-only backend, as most are: one address, and errors that answer
// 200. Real calls, real contexts, no model: what the API lists about itself is what gets called.

import { createServer, type Server } from 'node:http';
import { BrowserSession } from '@proov/browser';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { graphqlOutlineOf, graphqlReads, runApiChecks } from './api-checks.js';

const TOKEN = 'lab-token-0123456789abcdef';
const SCHEMA = {
  queryType: { name: 'Query' },
  types: [
    {
      name: 'Query',
      fields: [
        { name: 'invoices', args: [], type: { kind: 'LIST', ofType: { kind: 'OBJECT', name: 'Invoice' } } },
        { name: 'invoice', args: [{ name: 'id', type: { kind: 'NON_NULL' }, defaultValue: null }], type: { kind: 'OBJECT', name: 'Invoice' } },
      ],
    },
    { name: 'Invoice', fields: [{ name: 'id', args: [], type: { kind: 'SCALAR', name: 'ID' } }] },
  ],
};

let server: Server;
let base = '';
let crashes = false;
let openToVisitors = false;
const sent: string[] = [];
const session = new BrowserSession();

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const answer = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      const authed = req.headers.authorization === `Bearer ${TOKEN}`;
      if (req.method !== 'POST') return answer(404, { error: 'not found' });
      let query: unknown;
      try {
        query = (JSON.parse(raw) as { query?: unknown }).query;
      } catch {
        return answer(400, { errors: [{ message: 'not JSON' }] });
      }
      if (typeof query !== 'string' || !query.includes('}')) return answer(400, { errors: [{ message: 'Syntax error' }] });
      sent.push(query);
      if (query.includes('__schema')) return answer(200, { data: { __schema: SCHEMA } });
      if (!authed && !openToVisitors) return answer(200, { errors: [{ message: 'You must be signed in', extensions: { code: 'UNAUTHENTICATED' } }], data: { invoices: null } });
      if (crashes) return answer(200, { errors: [{ message: "Cannot read properties of undefined (reading 'toUpperCase')", extensions: { code: 'INTERNAL_SERVER_ERROR' } }], data: { invoices: null } });
      return answer(200, { data: { invoices: [{ id: 1 }] } });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const a = server.address();
  base = `http://127.0.0.1:${typeof a === 'object' && a ? a.port : 0}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  await new Promise((r) => server.close(r));
});

const reach = () => ({
  origin: base,
  site: `${base}/`,
  headers: {},
  landingOf: () => undefined,
  apiToken: { role: 'API token', value: TOKEN },
  newContext: () => session.newContext({ allowPrivate: true }),
});

/** The sweep as a scan runs it, on a site that takes no writes. */
const sweep = async () => {
  const reads = await graphqlReads(`${base}/graphql`, 'API token', [], reach());
  const runs = await runApiChecks({ ...reach(), checks: [], sweep: reads.checks, allowWrites: false, refuse: () => null });
  return { reads, run: runs[0]! };
};

describe('a GraphQL backend', () => {
  it('asks it what it can read, and calls each read that needs no value, even where writes are off', async () => {
    crashes = false;
    openToVisitors = false;
    sent.length = 0;
    const { reads, run } = await sweep();
    expect(reads.checks.map((c) => c.name)).toEqual(['GraphQL invoices']);
    expect(run.result.outcome).toBe('passed');
    expect(run.candidates).toEqual([]);
    expect(sent).toContain('query { invoices { id } }');
  }, 60_000);

  it('a crash that answers 200 is reported', async () => {
    crashes = true;
    openToVisitors = false;
    const { run } = await sweep();
    expect(run.result.outcome).toBe('failed');
    expect(run.result.reason).toContain('toUpperCase');
    expect(run.candidates.map((c) => c.ruleId)).toContain('api-check-failed');
    crashes = false;
  }, 60_000);

  it('a read open to a visitor is put to a person, by its field', async () => {
    openToVisitors = true;
    const { run } = await sweep();
    expect(run.candidates.find((c) => c.ruleId === 'api-open-without-login')?.title).toBe('POST /graphql invoices answers without a login');
    openToVisitors = false;
  }, 60_000);

  it('sends nothing, not even the question, to an address off the site', async () => {
    sent.length = 0;
    expect(await graphqlReads('https://elsewhere.test/graphql', 'API token', [], reach())).toEqual({ checks: [] });
    expect(await graphqlOutlineOf(fetch, 'https://elsewhere.test/graphql', `${base}/`, 'ProovBot', TOKEN)).toEqual([]);
    expect(sent).toEqual([]);
  }, 60_000);

  it('tells the planner what the API lists, and a token never follows a redirect', async () => {
    expect(await graphqlOutlineOf(fetch, `${base}/graphql`, `${base}/`, 'ProovBot', TOKEN)).toEqual(['query invoices { id }', 'query invoice(id!) { id }']);
    let carried: RequestInit | undefined;
    const ask = (async (_: unknown, init?: RequestInit) => ((carried = init), new Response('{}'))) as typeof fetch;
    await graphqlOutlineOf(ask, `${base}/graphql`, `${base}/`, 'ProovBot', TOKEN);
    expect(carried?.redirect).toBe('manual');
  }, 60_000);

  it('a field the review calls the check\'s guess is not a bug; one it calls real is', async () => {
    const check = { name: 'List', method: 'GET' as const, url: `${base}/graphql`, verify: 'It has a priority', expectFields: ['priority'] };
    const context = { request: { fetch: async () => ({ status: () => 200, headers: () => ({}), text: async () => '{"id":1}' }) }, close: async () => {} };
    const run = (real: boolean) =>
      runApiChecks({ ...reach(), newContext: async () => context as never, checks: [check], sweep: [], allowWrites: true, refuse: () => null, review: async () => (real ? { real: true as const } : { real: false as const, why: 'nothing promised a priority' }) });
    const guessed = (await run(false))[0]!;
    expect(guessed.result).toMatchObject({ outcome: 'not-verified', reason: 'It answered, but the check may be wrong: nothing promised a priority' });
    expect(guessed.candidates).toEqual([]);
    const real = (await run(true))[0]!;
    expect(real.result.outcome).toBe('failed');
    expect(real.candidates.map((c) => c.ruleId)).toEqual(['api-check-failed']);
  }, 60_000);
});

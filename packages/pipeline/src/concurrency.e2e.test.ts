// Many users at once, against a local site built to break under parallel use: a stock endpoint
// that fails when more than three requests overlap, a report endpoint that slows down with every
// request in flight, a feed that answers 429 when busy, a login that refuses more than three
// logins at once, and an account mode that keeps one session per account. Needs Chromium.

import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ApiEndpoint } from '@proov/api-testing';
import { BrowserSession } from '@proov/browser';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pickTargets, runConcurrency } from './concurrency.js';
import { RoleSession } from './role-session.js';

let server: Server;
let base = '';
const session = new BrowserSession();
const sessions = new Map<string, string>(); // sid → account
let singleSession = false;
/** Loads a session survives (the site ends it after that many logged-in requests). */
let sessionLimit = Infinity;
const used = new Map<string, number>();
let inFlight = 0;
let loginsInFlight = 0;
const hits: string[] = [];

const readBody = (req: IncomingMessage) =>
  new Promise<URLSearchParams>((resolve) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => resolve(new URLSearchParams(s)));
  });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const endpoint = (path: string, more: Partial<ApiEndpoint> = {}, origin = base): ApiEndpoint => ({
  key: `GET 127.0.0.1${path}`,
  method: 'GET',
  host: '127.0.0.1',
  path,
  query: [],
  calls: 1,
  statuses: { '200': 1 },
  p50: 50,
  p95: 50,
  pages: [],
  roles: [],
  contentType: 'application/json',
  shape: {},
  sample: `${origin}${path}`,
  withCookies: false,
  ...more,
});

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    hits.push(`${req.method} ${url.pathname}`);
    const sid = /(?:^|;\s*)sid=(\w+)/.exec(req.headers.cookie ?? '')?.[1];
    let user = sid ? sessions.get(sid) : undefined;
    const loggedInRoute = /^\/(account|api\/orders)/.test(url.pathname);
    if (user && sid && loggedInRoute) {
      used.set(sid, (used.get(sid) ?? 0) + 1);
      if (used.get(sid)! > sessionLimit) user = undefined;
    }
    const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const html = (body: string) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`);
    inFlight++;
    try {
      switch (`${req.method} ${url.pathname}`) {
        case 'GET /login':
          return html('<form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"><button>Log in</button></form>');
        case 'POST /login': {
          loginsInFlight++;
          const p = await readBody(req);
          // Long enough that logins started together overlap.
          await wait(800);
          const busy = loginsInFlight > 3;
          loginsInFlight--;
          if (busy || p.get('password') !== 'Pass-123-word') return html('<p class="error" role="alert">Too many attempts</p><form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"><button>Log in</button></form>');
          const id = Math.random().toString(36).slice(2);
          if (singleSession) for (const [k, v] of sessions) if (v === 'qa') sessions.delete(k);
          sessions.set(id, 'qa');
          return res.writeHead(302, { location: '/account', 'set-cookie': `sid=${id}; Path=/; HttpOnly` }).end();
        }
        case 'GET /account':
          if (!user) return res.writeHead(302, { location: '/login' }).end();
          return html('<h1>My account</h1>');
        case 'GET /':
          return html('<h1>Home</h1>');
        case 'GET /api/stock': {
          // Breaks when more than three requests overlap.
          await wait(150);
          return inFlight > 3 ? json(500, { error: 'deadlock' }) : json(200, { stock: 3 });
        }
        case 'GET /api/report':
          // Gets slower with every request in flight.
          await wait(150 + 400 * inFlight);
          return json(200, { ok: true });
        case 'GET /api/feed':
          await wait(100);
          return inFlight > 4 ? json(429, { error: 'slow down' }) : json(200, []);
        case 'GET /api/orders':
          if (!user) return json(401, {});
          await wait(50);
          return json(200, [{ id: 1 }]);
        default:
          return json(404, {});
      }
    } finally {
      inFlight--;
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => server.close(() => r()));
});

const customer = async () => {
  const run = new RoleSession('login-1', 'customer', { kind: 'password', input: { loginUrl: `${base}/login`, username: 'qa@shop.test', password: 'Pass-123-word' } }, { allowPrivate: true });
  expect((await run.login(session)).ok).toBe(true);
  return run;
};

describe('pickTargets', () => {
  it('reads only: key pages and GET endpoints that answered — never log-out, delete or redacted addresses', () => {
    const s = (path: string, more: Partial<ApiEndpoint> = {}) => endpoint(path, more, 'https://s.test');
    const t = pickTargets(
      [{ url: 'https://s.test/' }, { url: 'https://s.test/account/logout', role: 'customer' }, { url: 'https://s.test/orders', role: 'customer' }],
      [
        s('/api/stock', { calls: 9 }),
        s('/api/cart', { method: 'POST' }),
        s('/api/broken', { statuses: { '500': 2 } }),
        s('/api/items/delete'),
        s('/api/feed', { sample: 'https://s.test/api/feed?token=redacted' }),
        s('/api/orders', { roles: ['customer'] }),
      ],
    );
    expect(t.map((x) => [x.kind, x.label, x.role ?? null])).toEqual([
      ['page', '/', null],
      ['page', '/orders', 'customer'],
      ['api', 'GET /api/stock', null],
      ['api', 'GET /api/orders', 'customer'],
    ]);
  });
});

describe('many users at once (end to end)', () => {
  it('finds what fails, slows down or gets refused only under parallel use, and never writes', async () => {
    singleSession = false;
    hits.length = 0;
    const roles = new Map([['customer', await customer()]]);
    const { report, findings } = await runConcurrency({
      session,
      envType: 'test',
      sessions: 5,
      roles,
      pages: [{ url: `${base}/` }, { url: `${base}/account`, role: 'customer' }],
      endpoints: [endpoint('/api/stock'), endpoint('/api/report'), endpoint('/api/feed'), endpoint('/api/orders', { roles: ['customer'] })],
      visitorContext: () => session.newContext({ allowPrivate: true }),
      siteHeaders: {},
    });
    // Five logins at once: the site refuses more than three together.
    expect(report.logins).toEqual([expect.objectContaining({ role: 'customer', mode: 'parallel', attempted: 5 })]);
    expect(report.logins[0]!.ok).toBeLessThan(5);
    expect(report.logins[0]!.stillLoggedIn).toBe(report.logins[0]!.ok);
    const rule = (r: string) => findings.filter((f) => f.candidate.ruleId === r);
    expect(rule('conc-login-fails')).toEqual([expect.objectContaining({ role: 'customer', candidate: expect.objectContaining({ needsReview: true }) })]);
    expect(rule('conc-single-session')).toEqual([]);

    expect(rule('conc-errors').map((f) => f.candidate.title)).toEqual(['Fails when several users use it at once: GET /api/stock']);
    expect(rule('conc-errors')[0]!.candidate).toMatchObject({ severity: 'S2' });
    expect(rule('conc-errors')[0]!.candidate.needsReview).toBeUndefined();
    expect(rule('conc-slow').map((f) => f.candidate.title)).toContain('Slows down sharply when several users use it at once: GET /api/report');
    expect(rule('conc-rate-limited')).toHaveLength(1);
    // Logged-in endpoints were used by the account's sessions, and worked.
    const orders = report.targets.find((t) => t.label === 'GET /api/orders')!;
    expect(orders).toMatchObject({ role: 'customer' });
    expect(orders.load.ok).toBe(orders.load.requests);
    expect(orders.load.requests).toBeGreaterThan(0);
    // Reads only (the logins aside), and within the caps.
    expect(hits.filter((h) => !h.startsWith('GET') && h !== 'POST /login')).toEqual([]);
    expect(report.requests).toBeLessThanOrEqual(2000);
  }, 180_000);

  it('a site that keeps one session per account: logging in again ends the others', async () => {
    singleSession = true;
    const roles = new Map([['customer', await customer()]]);
    const { report, findings } = await runConcurrency({
      session,
      envType: 'production',
      sessions: 3,
      rounds: 1,
      roles,
      pages: [{ url: `${base}/account`, role: 'customer' }],
      endpoints: [],
      visitorContext: () => session.newContext({ allowPrivate: true }),
      siteHeaders: {},
    });
    // A login that finishes can end another still being checked: how many get in varies, but
    // at most one session is left — and the cause is named, not reported as failing logins.
    expect(report.logins[0]).toMatchObject({ attempted: 3 });
    expect(report.logins[0]!.stillLoggedIn).toBeLessThanOrEqual(1);
    expect(findings.map((f) => f.candidate.ruleId)).toEqual(['conc-single-session']);
  }, 120_000);

  it('sessions that end during the test are reported for review — never as failures under load', async () => {
    singleSession = false;
    sessionLimit = 3;
    used.clear();
    try {
      const roles = new Map([['customer', await customer()]]);
      const { report, findings } = await runConcurrency({
        session,
        envType: 'test',
        sessions: 3,
        rounds: 2,
        roles,
        pages: [{ url: `${base}/account`, role: 'customer' }],
        endpoints: [endpoint('/api/orders', { roles: ['customer'] })],
        visitorContext: () => session.newContext({ allowPrivate: true }),
        siteHeaders: {},
      });
      const rules = findings.map((f) => f.candidate.ruleId);
      expect(rules).toContain('conc-sessions-ended');
      expect(rules).not.toContain('conc-errors');
      expect(report.targets.reduce((n, t) => n + (t.load.loggedOut ?? 0), 0)).toBeGreaterThan(0);
      // A logged-in page that redirects to the login page is not counted as having worked.
      const account = report.targets.find((t) => t.label === '/account');
      if (account) expect(account.load.ok + (account.load.loggedOut ?? 0)).toBe(account.load.requests);
    } finally {
      sessionLimit = Infinity;
    }
  }, 120_000);
});

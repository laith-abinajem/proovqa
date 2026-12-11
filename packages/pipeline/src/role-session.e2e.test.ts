// The way into an app after each new login (needs Chromium): taken under the write permission it was first
// taken with, and a way in that no longer works is a failed login, not a session left at the door.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { BrowserSession } from '@proov/browser';
import type { FlowStep } from '@proov/replay';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RoleSession } from './role-session.js';
import { wayInAgain } from './scout.js';
import type { ModelGateway } from './triage.js';

const session = new BrowserSession();
let server: Server;
let base = '';
const posts: string[] = [];
let renewals = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (body: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><html><head><title>Clinic</title></head><body>${body}</body></html>`);
    if (req.method === 'POST') {
      posts.push(req.url ?? '');
      if (req.url === '/login') return res.writeHead(303, { location: '/choose', 'set-cookie': 'sid=1; Path=/' }).end();
      if (req.url === '/login-cards') return res.writeHead(303, { location: '/cards', 'set-cookie': 'sid=1; Path=/' }).end();
      return res.writeHead(303, { location: '/app' }).end();
    }
    if (req.url === '/login' || req.url === '/login-cards') return html(`<h1>Sign in</h1><form method="post" action="${req.url}"><input type="email" name="email"><input type="password" name="password"><button>Log in</button></form>`);
    if (!(req.headers.cookie ?? '').includes('sid=1')) return res.writeHead(303, { location: '/login' }).end();
    if (req.url === '/choose') return html('<h1>Choose a branch</h1><form method="post" action="/choose"><label>Branch <select name="b"><option>North</option><option>South</option></select></label><button>Continue</button></form>');
    // Each branch's card says when its plan renews, which moves on while a scan runs.
    if (req.url === '/cards') {
      renewals++;
      return html(`<h1>Choose a branch</h1><form method="post" action="/choose"><button name="b" value="n">North · renews in ${renewals} days</button><button name="b" value="s">South · renews in ${renewals} days</button></form>`);
    }
    return html('<h1>Patients</h1>');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => server.close(() => r()));
});

beforeEach(() => {
  posts.length = 0;
});

const press = (name: string): FlowStep => ({ kind: 'click', target: { css: '', role: 'button', name } });

async function nurse(steps: FlowStep[], writes: boolean): Promise<RoleSession> {
  const run = new RoleSession('login-1', 'nurse', { kind: 'password', input: { loginUrl: `${base}/login`, username: 'n@clinic.test', password: 'Nurse-Pass-1' } }, { allowPrivate: true });
  expect((await run.login(session)).ok).toBe(true);
  run.enteredApp({ steps, picks: steps.map((_, i) => i), landing: `${base}/app` }, { writes, refuse: () => null });
  posts.length = 0;
  return run;
}

describe('the way into the app after a new login', () => {
  it('where sending was off when Scout got in, taking it again sends nothing either', async () => {
    const run = await nurse([press('Continue')], false);
    expect(await run.relogin(session, run.gen)).toBe(true);
    expect(posts).toEqual(['/login']);
  }, 60_000);

  it('where it was sent, it is sent again, and each of the many users at once takes it too', async () => {
    const run = await nurse([press('Continue')], true);
    expect(await run.relogin(session, run.gen)).toBe(true);
    expect(posts).toEqual(['/login', '/choose']);
    posts.length = 0;
    const many = await run.loginMany(session, 2);
    expect(many.logins.map((l) => l.ok)).toEqual([true, true]);
    expect(posts.filter((p) => p === '/choose')).toHaveLength(2);
    await Promise.all(many.contexts.map((c) => c.close()));
  }, 60_000);

  it('a popup shown only once is skipped when it is gone; the choice after it is still made', async () => {
    const run = new RoleSession('login-1', 'nurse', { kind: 'password', input: { loginUrl: `${base}/login`, username: 'n@clinic.test', password: 'Nurse-Pass-1' } }, { allowPrivate: true });
    expect((await run.login(session)).ok).toBe(true);
    run.enteredApp({ steps: [press('Got it'), press('Continue')], picks: [1], landing: `${base}/app` }, { writes: true, refuse: () => null });
    posts.length = 0;
    expect(await run.relogin(session, run.gen)).toBe(true);
    expect(posts).toEqual(['/login', '/choose']);
  }, 60_000);

  it('a way in that no longer works is a failed login, and the session from before is kept', async () => {
    const run = await nurse([press('Gone')], true);
    const before = run.state;
    expect(await run.relogin(session, run.gen)).toBe(false);
    expect(run.state).toBe(before);
  }, 60_000);
});

/** An AI at the chooser: presses `branch`'s card by the words it shows now, and says so once in the app. */
const pressing = (branch: string, asked: string[]): ModelGateway => ({
  run: async (req) => {
    asked.push(req.prompt);
    if (/Address now: <address>[^<]*\/app<\/address>/.test(req.prompt)) return { text: '{"inside":true,"app":"A clinic"}' };
    const card = new RegExp(`button "(${branch}[^"]*)"`).exec(req.prompt)?.[1];
    return { text: JSON.stringify({ next: { kind: 'click', target: { role: 'button', name: card } }, choosing: branch }) };
  },
});

async function atCards(loginUrl: string, steps: FlowStep[], branch: string, asked: string[]): Promise<RoleSession> {
  const run = new RoleSession('login-2', 'nurse', { kind: 'password', input: { loginUrl, username: 'n@clinic.test', password: 'Nurse-Pass-1' } }, { allowPrivate: true });
  expect((await run.login(session)).ok).toBe(true);
  const reenter = wayInAgain({ gateway: pressing(branch, asked), origin: base, onSite: (u) => u.startsWith(base), allowWrites: true, choose: null });
  run.enteredApp({ steps, picks: [0], chose: 'North', landing: `${base}/app` }, { writes: true, refuse: () => null, reenter });
  posts.length = 0;
  return run;
}

describe('a way in whose words change while a scan runs', () => {
  it('the AI gets in again from the new login, into the same branch, by the words its card shows now', async () => {
    const asked: string[] = [];
    const run = await atCards(`${base}/login-cards`, [press('North · renews in 1 days')], 'North', asked);
    const before = run.state;
    expect(await run.relogin(session, run.gen)).toBe(true);
    expect(run.state).not.toBe(before);
    expect(posts).toEqual(['/login-cards', '/choose']);
    expect(asked[0]).toContain('The owner named: North');
  }, 90_000);

  it('the AI getting into another branch is a failed login, and the session from before is kept', async () => {
    const run = await atCards(`${base}/login-cards`, [press('North · renews in 1 days')], 'South', []);
    const before = run.state;
    expect(await run.relogin(session, run.gen)).toBe(false);
    expect(run.state).toBe(before);
  }, 90_000);

  it('the AI gets in again in the new login’s browser, after the one the account first signed in with has closed', async () => {
    const first = new BrowserSession();
    await first.open();
    const asked: string[] = [];
    const run = new RoleSession('login-3', 'nurse', { kind: 'password', input: { loginUrl: `${base}/login-cards`, username: 'n@clinic.test', password: 'Nurse-Pass-1' } }, { allowPrivate: true });
    try {
      expect((await run.login(first)).ok).toBe(true);
      const reenter = wayInAgain({ gateway: pressing('North', asked), origin: base, onSite: (u) => u.startsWith(base), allowWrites: true, choose: null });
      run.enteredApp({ steps: [press('North · renews in 1 days')], picks: [0], chose: 'North', landing: `${base}/app` }, { writes: true, refuse: () => null, reenter });
    } finally {
      await first.close();
    }
    expect(await run.relogin(session, run.gen)).toBe(true);
    expect(asked[0]).toContain('The owner named: North');
  }, 90_000);

  it('a way in that chose nothing is not taken again by the AI choosing a place by itself', async () => {
    const run = new RoleSession('login-4', 'nurse', { kind: 'password', input: { loginUrl: `${base}/login-cards`, username: 'n@clinic.test', password: 'Nurse-Pass-1' } }, { allowPrivate: true });
    expect((await run.login(session)).ok).toBe(true);
    const asked: string[] = [];
    const reenter = wayInAgain({ gateway: pressing('North', asked), origin: base, onSite: (u) => u.startsWith(base), allowWrites: true, choose: null });
    // A step that no longer works, which the way in took as no choice (a "Continue" with a place already selected).
    run.enteredApp({ steps: [press('Continue')], picks: [0], landing: `${base}/app` }, { writes: true, refuse: () => null, reenter });
    const before = run.state;
    expect(await run.relogin(session, run.gen)).toBe(false);
    expect(asked.length).toBeGreaterThan(0);
    expect(run.state).toBe(before);
  }, 90_000);

  it('while the steps as recorded still get in, the AI is not asked', async () => {
    const asked: string[] = [];
    const run = await atCards(`${base}/login`, [press('Continue')], 'North', asked);
    expect(await run.relogin(session, run.gen)).toBe(true);
    expect(posts).toEqual(['/login', '/choose']);
    expect(asked).toEqual([]);
  }, 90_000);
});

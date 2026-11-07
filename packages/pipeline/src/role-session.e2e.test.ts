// The way into an app after each new login (needs Chromium): taken under the write permission it was first
// taken with, and a way in that no longer works is a failed login, not a session left at the door.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { BrowserSession } from '@proov/browser';
import type { FlowStep } from '@proov/replay';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RoleSession } from './role-session.js';

const session = new BrowserSession();
let server: Server;
let base = '';
const posts: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (body: string) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html><head><title>Clinic</title></head><body>${body}</body></html>`);
    if (req.method === 'POST') {
      posts.push(req.url ?? '');
      if (req.url === '/login') return res.writeHead(303, { location: '/choose', 'set-cookie': 'sid=1; Path=/' }).end();
      return res.writeHead(303, { location: '/app' }).end();
    }
    if (req.url === '/login') return html('<h1>Sign in</h1><form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"><button>Log in</button></form>');
    if (!(req.headers.cookie ?? '').includes('sid=1')) return res.writeHead(303, { location: '/login' }).end();
    if (req.url === '/choose') return html('<h1>Choose a branch</h1><form method="post" action="/choose"><label>Branch <select name="b"><option>North</option><option>South</option></select></label><button>Continue</button></form>');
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

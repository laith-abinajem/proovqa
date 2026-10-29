// Runs the login executor in a real headless Chromium against a small local site with one
// login page per variant (classic form, two steps, script-only, dialog, CAPTCHA, two-factor).

import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasPasswordField, performLogin, samePage, scrub } from './login.js';

const USER = 'qa@shop.test';
const PASS = 'Corr3ct-H0rse!';

const page = (body: string) => `<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body>${body}</body></html>`;
const form = (action: string, extra = '') =>
  `<form method="post" action="${action}"><label>Email <input type="email" name="email"></label><label>Password <input type="password" name="password"></label>${extra}<button type="submit">Log in</button></form>`;

const posts: string[] = [];
const body = (req: IncomingMessage) =>
  new Promise<URLSearchParams>((resolve) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => resolve(new URLSearchParams(s)));
  });
const ok = (p: URLSearchParams) => p.get('email') === USER && p.get('password') === PASS;

let server: Server;
let base = '';
let browser: Browser;

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const html = (s: string, status = 200, headers: Record<string, string> = {}) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers }).end(page(s));
    const loggedIn = (req.headers.cookie ?? '').includes('sid=good');
    if (req.method === 'POST') posts.push(url.pathname);

    switch (`${req.method} ${url.pathname}`) {
      case 'GET /classic':
        return html(form('/classic'));
      case 'POST /classic': {
        const p = await body(req);
        if (ok(p)) return res.writeHead(302, { location: '/account', 'set-cookie': 'sid=good; Path=/; HttpOnly' }).end();
        return html(`<div class="error">Invalid email or password.</div>${form('/classic')}`, 200, { 'set-cookie': 'flash=1; Path=/' });
      }
      case 'GET /account':
        return loggedIn ? html('<h1>My account</h1><a href="/logout">Log out</a>') : res.writeHead(302, { location: '/classic' }).end();
      case 'GET /two-step':
        return html('<form method="post" action="/two-step"><input type="email" name="email" autocomplete="username"><button>Next</button></form>');
      case 'POST /two-step': {
        const p = await body(req);
        return html(`<form method="post" action="/two-step/password"><input type="hidden" name="email" value="${p.get('email') ?? ''}"><input type="password" name="password"><button>Sign in</button></form>`);
      }
      case 'POST /two-step/password': {
        const p = await body(req);
        return ok(p) ? res.writeHead(302, { location: '/account', 'set-cookie': 'sid=good; Path=/' }).end() : html(`<p role="alert">Wrong password</p>`);
      }
      case 'GET /spa':
        // No <form>: script reads the fields, calls the API and keeps a token in localStorage.
        return html(`<div id="app"><input id="user" type="text" name="username"><input type="password" id="pw"><button id="go">Sign in</button></div>
<script>document.getElementById('go').onclick = async () => {
  const r = await fetch('/api/login', { method: 'POST', body: new URLSearchParams({ email: document.getElementById('user').value, password: document.getElementById('pw').value }) });
  if (r.ok) { localStorage.setItem('token', 'abc'); document.getElementById('app').innerHTML = '<h1>Dashboard</h1>'; }
  else document.getElementById('app').insertAdjacentHTML('afterbegin', '<div role="alert">Nope</div>');
};</script>`);
      case 'POST /api/login':
        return ok(await body(req)) ? res.writeHead(200).end('{}') : res.writeHead(401).end('{}');
      case 'GET /dialog':
        return html(`<button id="open">Log in</button><div id="d" hidden>${form('/classic')}</div><script>document.getElementById('open').onclick = () => (document.getElementById('d').hidden = false)</script>`);
      case 'GET /captcha':
        return html(`<form method="post" action="/captcha"><input type="email" name="email"><input type="password" name="password"><div class="g-recaptcha"></div><button>Log in</button></form>`);
      case 'POST /captcha':
        return html(`<form method="post" action="/captcha"><input type="email" name="email"><input type="password" name="password"><div class="g-recaptcha"></div><button>Log in</button></form>`);
      case 'GET /otp':
        return html(form('/otp'));
      case 'POST /otp':
        return ok(await body(req))
          ? html('<form method="post" action="/otp/code"><input name="otp" autocomplete="one-time-code"><button>Verify</button></form>', 200, { 'set-cookie': 'pre=1; Path=/' })
          : html(form('/otp'));
      case 'GET /newsletter-only':
        return html('<h1>Welcome</h1><footer><form method="post" action="/subscribe"><p>Join our newsletter</p><input type="email" name="email"><button>Subscribe</button></form></footer>');
      default:
        return html('<h1>Not found</h1>', 404);
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await chromium.launch({ headless: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((r) => server.close(() => r()));
});

const login = async (path: string, password = PASS) => {
  const ctx = await browser.newContext();
  try {
    const out = await performLogin(ctx, { loginUrl: base + path, username: USER, password }, { timeoutMs: 40_000 });
    return { out, state: await ctx.storageState() };
  } finally {
    await ctx.close();
  }
};

describe('performLogin', () => {
  it('logs in on a classic login form and keeps the session', async () => {
    const { out, state } = await login('/classic');
    expect(out).toMatchObject({ ok: true });
    expect(samePage(out.landingUrl, `${base}/account`)).toBe(true);
    expect(state.cookies.some((c) => c.name === 'sid' && c.value === 'good')).toBe(true);
  }, 60_000);

  it('reports a rejected password with the site’s own message, and never echoes the password', async () => {
    const wrong = 'wr0ng-Pa55';
    const { out } = await login('/classic', wrong);
    expect(out.ok).toBe(false);
    expect(out.failure).toBe('rejected');
    expect(out.message).toContain('Invalid email or password.');
    expect(JSON.stringify(out)).not.toContain(wrong);
  }, 60_000);

  it('handles a two-step login (email, Next, then password)', async () => {
    const { out } = await login('/two-step');
    expect(out.ok).toBe(true);
    expect(samePage(out.landingUrl, `${base}/account`)).toBe(true);
  }, 60_000);

  it('handles a script-only login without a form (token kept in local storage)', async () => {
    const { out, state } = await login('/spa');
    expect(out.ok).toBe(true);
    expect(state.origins.some((o) => o.localStorage.some((e) => e.name === 'token'))).toBe(true);
  }, 60_000);

  it('opens a login form that sits behind a "Log in" button', async () => {
    const { out } = await login('/dialog');
    expect(out.ok).toBe(true);
  }, 60_000);

  it('names a CAPTCHA instead of trying to solve it', async () => {
    const { out } = await login('/captcha');
    expect(out).toMatchObject({ ok: false, failure: 'captcha' });
  }, 60_000);

  it('names a two-step code request', async () => {
    const { out } = await login('/otp');
    expect(out).toMatchObject({ ok: false, failure: 'two-factor' });
  }, 60_000);

  it('never uses a newsletter box as a login form', async () => {
    const before = posts.filter((p) => p === '/subscribe').length;
    const { out } = await login('/newsletter-only');
    expect(out).toMatchObject({ ok: false, failure: 'no-form' });
    expect(posts.filter((p) => p === '/subscribe').length).toBe(before);
  }, 60_000);

  it('reports a login page that does not exist', async () => {
    const { out } = await login('/nope');
    expect(out).toMatchObject({ ok: false, failure: 'unreachable' });
  }, 60_000);
});

describe('helpers', () => {
  it('samePage ignores query, hash and a trailing slash', () => {
    expect(samePage('https://a.test/login/?next=/x#f', 'https://a.test/login')).toBe(true);
    expect(samePage('https://a.test/login', 'https://b.test/login')).toBe(false);
  });
  it('hasPasswordField and scrub', () => {
    expect(hasPasswordField('<input name=p type=password>')).toBe(true);
    expect(hasPasswordField('<input type="text">')).toBe(false);
    expect(scrub('typed s3cret into s3cret', ['s3cret'])).toBe('typed •••• into ••••');
  });
});

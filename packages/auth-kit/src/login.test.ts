// Runs the login executor in a real headless Chromium against a small local site with one
// login page per variant (classic form, two steps, script-only, dialog, CAPTCHA, two-factor).

import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mailSource, MemoryInbox } from './inbox.js';
import { hasPasswordField, performLogin, samePage, scrub } from './login.js';
import { parseTotp, totpCode, type TotpConfig } from './totp.js';

const USER = 'qa@shop.test';
const PASS = 'Corr3ct-H0rse!';
const TOTP = parseTotp('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP') as TotpConfig;
/** The site accepts the current code and the one before it (normal clock tolerance). */
// The test account's mailbox: the site "sends" its sign-in emails here.
const inbox = new MemoryInbox();
const emailCodes = new Set<string>();
const magicTokens = new Set<string>();
const codeOk = (code: string | null) => !!code && [Date.now(), Date.now() - 30_000].some((t) => totpCode(TOTP, t) === code);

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
      case 'GET /hidden':
        // The login form is in the page but never shown (a phone-only layout that hides it).
        return html(`<div style="display:none">${form('/classic')}</div>`);
      case 'GET /captcha':
        return html(`<form method="post" action="/captcha"><input type="email" name="email"><input type="password" name="password"><div class="g-recaptcha"></div><button>Log in</button></form>`);
      case 'POST /captcha':
        return html(`<form method="post" action="/captcha"><input type="email" name="email"><input type="password" name="password"><div class="g-recaptcha"></div><button>Log in</button></form>`);
      case 'GET /otp':
      case 'GET /otp-boxes':
      case 'GET /otp-generic':
        return html(form(url.pathname));
      case 'POST /otp':
        // Password accepted: now the authenticator code, one field.
        return ok(await body(req))
          ? html('<form method="post" action="/otp/code"><label>Authentication code <input name="otp" autocomplete="one-time-code" inputmode="numeric"></label><button>Verify</button></form>', 200, { 'set-cookie': 'pre=1; Path=/' })
          : html(form('/otp'));
      case 'POST /otp-boxes':
        // One box per digit; a script joins them.
        return ok(await body(req))
          ? html(
              `<form method="post" action="/otp/code"><p>Enter your code</p>${[0, 1, 2, 3, 4, 5].map((i) => `<input class="d" maxlength="1" inputmode="numeric" aria-label="Digit ${i + 1}">`).join('')}<input type="hidden" name="otp"><button>Verify</button></form><script>document.forms[0].onsubmit = () => { document.forms[0].otp.value = [...document.querySelectorAll('.d')].map((x) => x.value).join(''); };</script>`,
              200,
              { 'set-cookie': 'pre=1; Path=/' },
            )
          : html(form('/otp-boxes'));
      case 'POST /otp-generic':
        // A field named only "code", on a page that says what it is for.
        return ok(await body(req))
          ? html('<h1>Two-step verification</h1><p>Enter the 6-digit code from your authenticator app.</p><form method="post" action="/otp/code"><input name="code" type="text"><button>Continue</button></form>', 200, { 'set-cookie': 'pre=1; Path=/' })
          : html(form('/otp-generic'));
      case 'POST /otp/code': {
        const p = await body(req);
        return codeOk(p.get('otp') ?? p.get('code'))
          ? res.writeHead(302, { location: '/account', 'set-cookie': 'sid=good; Path=/' }).end()
          : html('<p class="error">Invalid authentication code.</p><form method="post" action="/otp/code"><input name="otp" autocomplete="one-time-code"><button>Verify</button></form>');
      }
      case 'GET /email-code':
      case 'GET /email-never':
        return html(form(url.pathname));
      case 'POST /email-code': {
        // Password right: a 6-digit code goes to the account's email.
        if (!ok(await body(req))) return html(form('/email-code'));
        const code = String(100000 + Math.floor(Math.random() * 900000));
        emailCodes.add(code);
        inbox.deliver(USER, { subject: 'Your sign-in code', html: `<p>Hi! Since 2019 we keep your account safe.</p><p>Your verification code:</p><h2>${code}</h2>` });
        return html('<h1>Check your email</h1><p>We sent a 6-digit code to your email.</p><form method="post" action="/email-code/verify"><input name="code"><button>Verify</button></form>', 200, { 'set-cookie': 'pre=1; Path=/' });
      }
      case 'POST /email-code/verify': {
        const code = (await body(req)).get('code') ?? '';
        if (!emailCodes.delete(code)) return html('<p class="error">That code is not right.</p><form method="post" action="/email-code/verify"><input name="code"><button>Verify</button></form>');
        return res.writeHead(302, { location: '/account', 'set-cookie': 'sid=good; Path=/' }).end();
      }
      case 'POST /email-never':
        // Says it sent a code, but the email never arrives.
        return ok(await body(req)) ? html('<p>We sent a code to your email.</p><form method="post" action="/x"><input name="otp" autocomplete="one-time-code"><button>Verify</button></form>') : html(form('/email-never'));
      case 'GET /magic':
        // No password at all: "email me a sign-in link".
        return html('<h1>Sign in</h1><form method="post" action="/magic"><label>Email <input type="email" name="email"></label><button>Email me a sign-in link</button></form>');
      case 'POST /magic': {
        const email = (await body(req)).get('email') ?? '';
        if (email === USER) {
          const token = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
          magicTokens.add(token);
          inbox.deliver(USER, { subject: 'Sign in to Shop', html: `<a href="${base}/help">Help</a> <a href="${base}/magic/verify?token=${token}">Sign in to Shop</a> <a href="${base}/unsubscribe?t=${token}">Unsubscribe</a>` });
        }
        return html('<h1>Check your email</h1><p>We sent you a sign-in link.</p>');
      }
      case 'GET /magic/verify':
        return magicTokens.delete(url.searchParams.get('token') ?? '') ? res.writeHead(302, { location: '/account', 'set-cookie': 'sid=good; Path=/' }).end() : html('<h1>This link has expired</h1>', 410);
      case 'GET /gift':
        return html(form('/gift'));
      case 'POST /gift':
        // Logged in; the account page has a gift-card box named "code" — not a two-step login.
        return ok(await body(req)) ? res.writeHead(302, { location: '/wallet', 'set-cookie': 'sid=good; Path=/' }).end() : html(form('/gift'));
      case 'GET /wallet':
        return html('<h1>Wallet</h1><form><label>Gift card <input name="code"></label><button>Redeem</button></form>');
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

const login = async (path: string, password = PASS, totp?: TotpConfig, mail?: { waitMs: number }) => {
  const ctx = await browser.newContext();
  try {
    const out = await performLogin(
      ctx,
      { loginUrl: base + path, username: USER, password, ...(totp ? { totp } : {}), ...(mail ? { mail: mailSource(inbox, USER, base, 50) } : {}) },
      { timeoutMs: 90_000, ...(mail ? { emailWaitMs: mail.waitMs } : {}) },
    );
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

  it('a login form that is on the page but not shown (a phone layout that hides it) is no form: said at once, nothing typed', async () => {
    const t0 = Date.now();
    posts.length = 0;
    const { out } = await login('/hidden');
    expect(out).toMatchObject({ ok: false, failure: 'no-form' });
    expect(out.message).toContain('No login form found');
    expect(Date.now() - t0).toBeLessThan(20_000);
    expect(posts).toEqual([]);
  }, 60_000);

  it('names a CAPTCHA instead of trying to solve it', async () => {
    const { out } = await login('/captcha');
    expect(out).toMatchObject({ ok: false, failure: 'captcha' });
  }, 60_000);

  it('names a two-step code request when no authenticator key was given', async () => {
    const { out } = await login('/otp');
    expect(out).toMatchObject({ ok: false, failure: 'two-factor' });
    expect(out.message).toContain("account's setup key");
  }, 60_000);

  it('types the authenticator code on a two-step login', async () => {
    const { out, state } = await login('/otp', PASS, TOTP);
    expect(out).toMatchObject({ ok: true });
    expect(samePage(out.landingUrl, `${base}/account`)).toBe(true);
    expect(state.cookies.some((c) => c.name === 'sid' && c.value === 'good')).toBe(true);
    expect(JSON.stringify(out)).not.toContain(TOTP.secret);
  }, 120_000);

  it('fills a code split into one box per digit', async () => {
    const { out } = await login('/otp-boxes', PASS, TOTP);
    expect(out).toMatchObject({ ok: true });
  }, 120_000);

  it('recognises a generic "code" field when the page says it is a verification code', async () => {
    const { out } = await login('/otp-generic', PASS, TOTP);
    expect(out).toMatchObject({ ok: true });
  }, 120_000);

  it('does not mistake a gift-card "code" box for two-step login', async () => {
    const { out } = await login('/gift');
    expect(out).toMatchObject({ ok: true });
    expect(samePage(out.landingUrl, `${base}/wallet`)).toBe(true);
  }, 60_000);

  it('reports a wrong authenticator key after one retry with the next code', async () => {
    const wrong = parseTotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ') as TotpConfig;
    const { out } = await login('/otp', PASS, wrong);
    expect(out).toMatchObject({ ok: false, failure: 'rejected' });
    expect(out.message).toContain('Invalid authentication code.');
    expect(out.message).toContain('setup key');
    expect(JSON.stringify(out)).not.toContain(wrong.secret);
  }, 120_000);

  it('types the code the site emailed after the password, and deletes the email', async () => {
    const { out, state } = await login('/email-code', PASS, undefined, { waitMs: 10_000 });
    expect(out).toMatchObject({ ok: true });
    expect(out.message).toContain('sign-in email');
    expect(state.cookies.some((c) => c.name === 'sid' && c.value === 'good')).toBe(true);
    expect(inbox.size).toBe(0);
  }, 60_000);

  it('opens the emailed sign-in link on a site with no password, and never reports its token', async () => {
    const { out } = await login('/magic', '', undefined, { waitMs: 10_000 });
    expect(out).toMatchObject({ ok: true });
    expect(samePage(out.landingUrl, `${base}/account`)).toBe(true);
    expect(JSON.stringify(out)).not.toContain('token=');
  }, 60_000);

  it('says so when the sign-in email never arrives', async () => {
    const { out } = await login('/email-never', PASS, undefined, { waitMs: 1500 });
    expect(out).toMatchObject({ ok: false, failure: 'no-email' });
    expect(out.message).toContain(USER);
  }, 60_000);

  it('without email sign-in, an emailed code is named, not guessed', async () => {
    const { out } = await login('/email-code');
    expect(out).toMatchObject({ ok: false, failure: 'two-factor' });
    expect(out.message).toContain('email sign-in');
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

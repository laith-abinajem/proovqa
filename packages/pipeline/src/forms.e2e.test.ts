// End to end: form testing on a site with every kind of form — a normal contact form, one whose
// server fails, one that refuses without saying why, a sign-up form, a login form, and an app
// screen whose "Add customer" button opens a form without a <form> tag. Run once without
// permission (nothing may reach the server) and once with "Submit forms with test data". A
// logged-in notes page whose session ends after a few loads checks that the cases go on after
// a new login. Needs Postgres (proov_test) and Chromium.

import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BrowserSession } from '@proov/browser';
import { arabicDetail, arabicTitle } from '@proov/report';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testForms, type FormReport } from './forms.js';
import { createScan } from './project.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-forms-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
const posts: string[] = [];
/** Sessions of the logged-in notes page: page loads left before the site ends each one. */
const noteSessions = new Map<string, number>();
let server: Server;
let base = '';

const doc = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta name="description" content="Forms test"></head><body><nav><a href="/">Home</a> <a href="/contact">Contact</a> <a href="/broken">Quote</a> <a href="/silent">Newsletter</a> <a href="/join">Join</a> <a href="/login">Log in</a> <a href="/customers">Customers</a></nav><main>${body}</main></body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const send = (status: number, html: string) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(html);
    if (req.method !== 'GET') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        posts.push(`${req.method} ${req.url}`);
        if (req.url === '/broken') return send(500, doc('Error', '<h1>Internal Server Error</h1>'));
        if (req.url === '/api/customers') return res.writeHead(201, { 'content-type': 'application/json' }).end('{"id":1}');
        return send(200, doc('Thanks', '<p role="status">Thanks — we got it.</p>'));
      });
      return;
    }
    switch (req.url) {
      // A script that never ends freezes the page: at once, or a moment after it shows its form.
      case '/frozen-now':
        return send(200, doc('Frozen', '<form><label>Email <input name="email" type="email" required></label><button>Send</button></form><script>for (;;) {}</script>'));
      case '/frozen-later':
        return send(200, doc('Frozen later', '<form><label>Email <input name="email" type="email" required></label><button>Send</button></form><script>setTimeout(() => { for (;;) {} }, 1500)</script>'));
      case '/':
        return send(200, doc('Home', '<h1>Forms test</h1>'));
      case '/contact':
        return send(
          200,
          doc(
            'Contact',
            `<h1>Contact</h1><form method="post" action="/contact">
              <label>Name * <input name="name" required></label>
              <label>Email * <input type="email" name="email" required></label>
              <label>Phone <input type="tel" name="phone"></label>
              <label>Message * <textarea name="message" required></textarea></label>
              <button>Send</button></form>`,
          ),
        );
      case '/broken':
        // No checks in the page, and the server fails on every request.
        return send(200, doc('Quote', `<h1>Get a quote</h1><form method="post" action="/broken" novalidate><label>Company <input name="company" required></label><button>Request quote</button></form>`));
      case '/silent':
        // Refuses an empty email in a script, but never says why.
        return send(
          200,
          doc('Newsletter', `<h1>Updates</h1><form method="post" action="/subscribe" novalidate id="s"><label>Your email <input type="email" name="email" required></label><button>Get updates</button></form>
            <script>document.getElementById('s').onsubmit = (e) => { if (!document.querySelector('#s input').value.includes('@')) e.preventDefault(); };</script>`),
        );
      case '/join':
        return send(200, doc('Join', `<h1>Join</h1><form method="post" action="/join"><label>Email <input type="email" name="email" required></label><label>Password <input type="password" name="pw" autocomplete="new-password" required></label><button>Create account</button></form>`));
      case '/login':
        return send(200, doc('Log in', `<h1>Log in</h1><form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"><button>Log in</button></form>`));
      case '/customers':
        return send(
          200,
          doc(
            'Customers',
            `<h1>Customers</h1><button id="add">Add customer</button><div id="dlg" role="dialog" hidden><label>Customer name * <input name="customer" required></label><label>Phone <input type="tel" name="cphone"></label><button id="save">Save</button></div>
            <script>document.getElementById('add').onclick = () => (document.getElementById('dlg').hidden = false);
            document.getElementById('save').onclick = async () => { const n = document.querySelector('[name=customer]'); if (!n.value.trim()) { n.setAttribute('aria-invalid', 'true'); return; } await fetch('/api/customers', { method: 'POST', body: n.value }); document.getElementById('dlg').insertAdjacentHTML('beforeend', '<p role="status">Customer saved</p>'); };</script>`,
          ),
        );
      case '/notes': {
        // Not linked: only the session test opens it.
        const sid = /(?:^|;\s*)sid=(\w+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
        const left = noteSessions.get(sid) ?? 0;
        if (left <= 0) return res.writeHead(302, { location: '/login' }).end();
        noteSessions.set(sid, left - 1);
        return send(200, doc('Notes', `<h1>Notes</h1><form method="post" action="/notes"><label>Note * <textarea name="note" required maxlength="200"></textarea></label><button>Save note</button></form>`));
      }
      default:
        return send(404, doc('Not found', '<h1>Not found</h1>'));
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await freshSite(db, base);
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

const scanWith = async (submitForms: boolean) => {
  const scanId = await createScan(db, `${base}/`, { maxPages: 8, maxFullPages: 7, envType: 'production', submitForms });
  const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 8, maxFullPages: 7 } });
  expect(out.status).toBe('done');
  const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
  const cov = scan!.coverage as { forms: { found: number; tested: number; created: number; reports: FormReport[] }; notCovered: string[] };
  const report = (path: string) => cov.forms.reports.find((r) => r.pageUrl === `${base}${path}`)!;
  return { cov, findings, report };
};

describe('form testing (end to end)', () => {
  it('without permission: every case runs in the page, and nothing reaches the server', async () => {
    posts.length = 0;
    const { cov, report } = await scanWith(false);
    expect(posts, 'requests that reached the server').toEqual([]);
    expect(cov.forms.found).toBe(6);
    const contact = report('/contact');
    expect(contact.cases.map((c) => [c.name, c.result])).toEqual(
      expect.arrayContaining([
        ['Empty form', 'ok'],
        ['Only the required fields', 'ok'],
        ['Complete, correct entry', 'ok'],
        ['Arabic, emoji and quotes', 'ok'],
      ]),
    );
    expect(contact.cases.find((c) => c.name.startsWith('Email:'))).toMatchObject({ result: 'ok', sent: false });
    expect(contact.cases.every((c) => !c.sent)).toBe(true);
    expect(report('/login')).toMatchObject({ tested: false, note: expect.stringContaining('Login form') });
    expect(cov.notCovered.some((n) => n.includes('checked without sending'))).toBe(true);
  }, 900_000);

  it('with permission: correct entries are saved, server failures and silent refusals are bugs, accounts and logins are never sent', async () => {
    posts.length = 0;
    const { cov, findings, report } = await scanWith(true);
    // Never sent: the login and the sign-up form.
    expect(posts.filter((p) => p.endsWith('/login') || p.endsWith('/join'))).toEqual([]);
    expect(report('/join')).toMatchObject({ tested: true, note: expect.stringContaining('never creates accounts') });
    expect(report('/join').cases.every((c) => !c.sent)).toBe(true);

    // The contact form saved its correct entries; the dialog form behind "Add customer" too.
    expect(report('/contact').cases.find((c) => c.name === 'Complete, correct entry')).toMatchObject({ result: 'ok', sent: true, status: 200 });
    const customers = report('/customers');
    expect(customers).toMatchObject({ openedWith: 'Add customer' });
    expect(customers.cases.find((c) => c.name === 'Complete, correct entry')).toMatchObject({ result: 'ok', sent: true, status: 201 });
    expect(customers.cases.find((c) => c.name === 'Empty form')).toMatchObject({ result: 'ok', sent: false });
    expect(cov.forms.created).toBeGreaterThanOrEqual(3);
    expect(posts).toContain('POST /api/customers');

    // Bugs: the quote form's server fails; the newsletter form refuses without a word.
    const rules = (path: string) => findings.filter((f) => f.url === `${base}${path}`).map((f) => f.ruleId);
    expect(rules('/broken')).toContain('form-server-error');
    expect(findings.find((f) => f.ruleId === 'form-server-error')).toMatchObject({ type: 'bug', severity: 'S2' });
    expect(rules('/silent')).toContain('form-error-not-shown');
    // Spaces-only names reach the server and are saved: reported for review, not as a bug.
    const spaces = findings.find((f) => f.ruleId === 'form-invalid-accepted' && f.url === `${base}/contact` && f.title.includes('Spaces only'));
    expect(spaces?.type).toBe('needs-review');
  }, 400_000);

  it('a logged-in form whose session ends between cases: logs in again and goes on; says so when it cannot', async () => {
    const browser = new BrowserSession();
    await browser.open();
    try {
      let sid = 's0';
      let renewals = 0;
      const run = (canRenew: boolean) =>
        testForms([{ url: `${base}/notes`, role: 'customer' }], {
          submit: false,
          email: 'qa@proovqa.com',
          maxForms: 5,
          contextFor: async () => {
            const ctx = await browser.newContext({ allowPrivate: true });
            await ctx.addCookies([{ name: 'sid', value: sid, url: base }]);
            return ctx;
          },
          checkSession: async (_t, finalUrl) => {
            if (!finalUrl.endsWith('/login')) return 'live';
            if (!canRenew) return 'ended';
            sid = `s${++renewals}`;
            noteSessions.set(sid, 3);
            return 'renewed';
          },
          saveShot: async () => null,
        });

      noteSessions.set(sid, 3);
      const live = await run(true);
      expect(live.notes).toEqual([]);
      expect(live.reports).toHaveLength(1);
      const notes = live.reports[0]!;
      expect(notes).toMatchObject({ role: 'customer', tested: true });
      expect(notes.cases.length).toBeGreaterThanOrEqual(4);
      // No case was lost to the logout: each one found the form again, logged in.
      expect(notes.cases.filter((c) => /logged out|could not be found|could not run/.test(c.detail))).toEqual([]);
      expect(notes.cases.find((c) => c.name === 'Empty form')).toMatchObject({ result: 'ok' });
      expect(notes.cases.find((c) => c.name === 'Complete, correct entry')).toMatchObject({ result: 'ok' });
      expect(renewals, 'new logins during the cases').toBeGreaterThanOrEqual(1);

      // Every session ended and no new login works: no form, and a note that says why.
      noteSessions.clear();
      const ended = await run(false);
      expect(ended.reports).toEqual([]);
      expect(ended.notes).toEqual([expect.stringContaining('logged the "customer" test account out')]);
    } finally {
      await browser.close();
    }
  }, 300_000);

  it('a page that stops responding ends with a note — it never holds the scan', async () => {
    const browser = new BrowserSession();
    await browser.open();
    try {
      const t0 = Date.now();
      const r = await testForms([{ url: `${base}/frozen-now` }, { url: `${base}/frozen-later` }], {
        submit: false,
        email: 'qa@proovqa.com',
        maxForms: 5,
        pageLimitMs: 8000,
        caseLimitMs: 8000,
        contextFor: () => browser.newContext({ allowPrivate: true }),
        saveShot: async () => null,
      });
      expect(Date.now() - t0).toBeLessThan(60_000);
      // Frozen before its form could be read: not tested, and the notes say why.
      expect(r.notes).toEqual([expect.stringMatching(/^Forms on .*\/frozen-now were not tested: the page stopped responding: looking for its forms did not finish within 8 s\.$/)]);
      // Frozen during the first case: that case says so, and the later ones are not run.
      expect(r.reports).toHaveLength(1);
      expect(r.reports[0]!.cases).toEqual([expect.objectContaining({ result: 'review', detail: expect.stringContaining('The case could not run: the page stopped responding') })]);
      expect(r.reports[0]!.note).toContain('The page stopped responding during "Empty form", so the later cases were not run.');
    } finally {
      await browser.close();
    }
  }, 120_000);
});

// Several users saving at once, and rate limits: a site whose members list refuses a repeated
// email but checks before it saves (so entries sent together all pass), an orders list that fails
// when two saves overlap, a login with no limit and one that answers 429 after five tries, and a
// password-reset form with no limit.
describe('several users saving at once, and rate limits (end to end)', () => {
  let site: Server;
  let url = '';
  const members = new Set<string>();
  let ordersInFlight = 0;
  let limitedTries = 0;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><main>${body}</main></body></html>`;
  // A form that saves with fetch and shows the answer.
  const app = (title: string, api: string, fields: string, button: string) =>
    page(
      title,
      `<h1>${title}</h1><form id="f">${fields}<button>${button}</button></form><p id="msg" role="status"></p>
      <script>document.getElementById('f').addEventListener('submit', async (e) => { e.preventDefault();
        const r = await fetch('${api}', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
        document.getElementById('msg').textContent = r.status < 300 ? 'Saved' : r.status === 409 ? 'Already exists' : 'Something went wrong'; });</script>`,
    );
  const login = (action: string) => page('Log in', `<h1>Log in</h1><form method="post" action="${action}"><label>Email <input name="email" type="email" required></label><label>Password <input name="password" type="password" required></label><button>Log in</button></form>`);

  beforeAll(async () => {
    site = createServer((req, res) => {
      const html = (status: number, body: string) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(body);
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', async () => {
          if (req.url === '/api/members') {
            const email = String((JSON.parse(body || '{}') as { email?: string }).email ?? '');
            if (members.has(email)) return res.writeHead(409, { 'content-type': 'application/json' }).end('{"error":"already a member"}');
            await wait(300); // checked, then saved: entries that arrive together all pass the check
            members.add(email);
            return res.writeHead(201, { 'content-type': 'application/json' }).end(`{"id":${members.size}}`);
          }
          if (req.url === '/api/orders') {
            if (ordersInFlight > 0) return res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"deadlock detected"}');
            ordersInFlight++;
            await wait(300);
            ordersInFlight--;
            return res.writeHead(201, { 'content-type': 'application/json' }).end('{"id":1}');
          }
          if (req.url === '/signin') return html(200, page('Log in', '<p role="alert">Wrong email or password.</p>'));
          if (req.url === '/signin-limited') return ++limitedTries > 5 ? html(429, page('Slow down', '<p role="alert">Too many attempts. Try again later.</p>')) : html(200, page('Log in', '<p role="alert">Wrong email or password.</p>'));
          if (req.url === '/forgot') return html(200, page('Check your email', '<p role="status">If the address has an account, we sent a link.</p>'));
          return html(404, page('Not found', 'Not found'));
        });
        return;
      }
      switch (req.url) {
        case '/members':
          return html(200, app('Members', '/api/members', '<label>Name <input name="name" required></label><label>Email <input name="email" type="email" required></label>', 'Add member'));
        case '/orders':
          return html(200, app('Orders', '/api/orders', '<label>Item <input name="item" required></label>', 'Place order'));
        case '/signin':
          return html(200, login('/signin'));
        case '/signin-limited':
          return html(200, login('/signin-limited'));
        case '/forgot':
          return html(200, page('Forgot password', '<h1>Forgot your password?</h1><form method="post" action="/forgot"><label>Email <input name="email" type="email" required></label><button>Send reset link</button></form>'));
        default:
          return html(404, page('Not found', 'Not found'));
      }
    });
    await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    site.closeAllConnections();
    await new Promise<void>((r) => site.close(() => r()));
  });

  it('finds duplicates and failures under parallel saves, a double click that saves twice, and login and reset forms without limits', async () => {
    const browser = new BrowserSession();
    await browser.open();
    try {
      const r = await testForms(['/members', '/orders', '/signin', '/signin-limited', '/forgot'].map((p) => ({ url: `${url}${p}` })), {
        submit: true,
        together: 5,
        rateLimits: true,
        email: 'qa-forms@inbox.proovqa.com',
        maxForms: 10,
        contextFor: () => browser.newContext({ allowPrivate: true }),
        saveShot: async () => null,
      });
      const found = r.candidates.map((c) => `${c.candidate.ruleId} ${new URL(c.target.url).pathname}`);
      const report = (path: string) => r.reports.find((x) => new URL(x.pageUrl).pathname === path)!;

      // Members: refused in a row, saved more than once when sent together — confirmed in two rounds.
      expect(report('/members').together).toMatchObject({ sessions: 5, inARow: [201, 409] });
      expect(found).toContain('conc-write-duplicates /members');
      expect(r.candidates.find((c) => c.candidate.ruleId === 'conc-write-duplicates')!.candidate).toMatchObject({ severity: 'S2', reproductions: 2 });
      expect(found).toContain('form-double-submit /members');
      // Every saved entry is in the cleanup ledger.
      expect(report('/members').records!.length).toBe(report('/members').created);

      // Orders: fine alone, server errors when saves overlap.
      expect(found).toContain('conc-write-errors /orders');
      expect(found).not.toContain('conc-write-duplicates /orders');
      // Both answer a save with an id only: the address Proov makes from it is not the site's word,
      // so a 404 there is no "saved entry missing".
      expect(found.filter((f) => f.startsWith('form-saved-'))).toEqual([]);

      // Logins: no limit on one, HTTP 429 after five tries on the other.
      expect(found).toContain('sec-no-login-rate-limit /signin');
      expect(report('/signin').rateLimit).toMatchObject({ kind: 'login', attempts: 15, protection: null });
      expect(found).not.toContain('sec-no-login-rate-limit /signin-limited');
      expect(report('/signin-limited').rateLimit!.protection).toMatch(/HTTP 429/);

      // Reset: no limit.
      expect(found).toContain('sec-no-reset-rate-limit /forgot');
      expect(report('/forgot').rateLimit).toMatchObject({ kind: 'reset', attempts: 6, protection: null });

      // Every new finding reads in Arabic too, title and detail.
      for (const { candidate: c } of r.candidates.filter((x) => /^(conc-write|form-double|sec-no-)/.test(x.candidate.ruleId))) {
        expect(arabicTitle(c.ruleId, c.title), c.title).not.toBeNull();
        expect(arabicDetail(c.ruleId, c.detail ?? ''), c.detail).not.toBeNull();
      }
    } finally {
      await browser.close();
    }
  }, 400_000);
});


// The bug zoo's backend project (bugzoo/p5-invoices): a small signed-in invoices app with pages, a login
// and a JSON API, served for the end-to-end tests with its planted bugs on or off.

import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface InvoiceBugs {
  /** GET /api/invoices/<not a number> crashes with a stack trace instead of answering 400. */
  apiBadIdCrashes: boolean;
  /** POST /api/invoices with an empty body crashes instead of answering 400. */
  apiEmptyBodyCrashes: boolean;
  /** GET /api/invoices answers without a login. */
  apiListOpen: boolean;
  /** Any password signs in to a known account. */
  anyPassword: boolean;
  /** /admin/users opens with no login at all. */
  adminPageOpen: boolean;
  /** /admin/users opens for the clerk, who is not an admin. */
  clerkSeesAdmin: boolean;
  /** "Log out" keeps the session alive. */
  logoutKeepsSession: boolean;
  /** Invoice 8 shows 135.00 SAR on its own page and 120.00 SAR everywhere else. */
  totalsDiffer: boolean;
}

export const ALL_BUGS: InvoiceBugs = { apiBadIdCrashes: true, apiEmptyBodyCrashes: true, apiListOpen: true, anyPassword: true, adminPageOpen: true, clerkSeesAdmin: true, logoutKeepsSession: true, totalsDiffer: true };
export const NO_BUGS: InvoiceBugs = { apiBadIdCrashes: false, apiEmptyBodyCrashes: false, apiListOpen: false, anyPassword: false, adminPageOpen: false, clerkSeesAdmin: false, logoutKeepsSession: false, totalsDiffer: false };

export const ACCOUNTS = {
  admin: { email: 'admin@zoo.test', password: 'Admin-Pass-1' },
  clerk: { email: 'clerk@zoo.test', password: 'Clerk-Pass-1' },
} as const;

type Role = keyof typeof ACCOUNTS;

interface Invoice {
  id: number;
  customer: string;
  total: number;
}

export interface InvoicesApp {
  base: string;
  /** Invoices the API created during this run. */
  created: Invoice[];
  /** Times the login form received a known account's wrong password. */
  wrongPasswords: number;
  /** Times the log-out address was opened. */
  logouts: number;
  /** The requests the API received, as "METHOD /path". */
  apiCalls: string[];
  close: () => Promise<void>;
}

const page = (title: string, nav: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} — Ledger</title><meta name="description" content="Ledger keeps a small team's invoices."></head><body><nav>${nav}</nav><main><h1>${title}</h1>${body}</main></body></html>`;

const VISITOR_NAV = '<a href="/">Home</a> <a href="/login">Sign in</a>';
const navFor = (role: Role) => `<a href="/dashboard">Dashboard</a> <a href="/invoices">Invoices</a> ${role === 'admin' ? '<a href="/admin/users">Users</a> ' : ''}<a href="/logout">Log out</a>`;
const money = (n: number) => `${n.toFixed(2)} SAR`;

const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString('utf8')));
    req.on('end', () => resolve(body));
  });

const STACK = 'TypeError: Cannot read properties of undefined\n    at invoiceHandler (/srv/ledger/api/invoices.js:42:17)\n    at Layer.handle (/srv/ledger/node_modules/router/layer.js:95:5)';

export async function startInvoicesApp(bugs: InvoiceBugs): Promise<InvoicesApp> {
  const invoices: Invoice[] = [
    { id: 7, customer: 'Acme Trading', total: 120 },
    { id: 8, customer: 'Beta Foods', total: 120 },
  ];
  const sessions = new Map<string, Role>();
  const app: InvoicesApp = { base: '', created: [], wrongPasswords: 0, logouts: 0, apiCalls: [], close: async () => {} };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://zoo.test');
    const path = url.pathname;
    const sid = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
    const role = sid ? sessions.get(sid) : undefined;
    const html = (s: string, status = 200) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(s);
    const json = (status: number, v: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
    const toLogin = () => res.writeHead(302, { location: `/login?next=${encodeURIComponent(path)}` }).end();

    if (path.startsWith('/api/')) {
      app.apiCalls.push(`${req.method} ${req.url}`);
      const raw = await readBody(req);
      if (path === '/api/me') return role ? json(200, { email: ACCOUNTS[role].email, role }) : json(401, { error: 'sign in first' });
      if (path === '/api/invoices' && req.method === 'GET') return role || bugs.apiListOpen ? json(200, { invoices }) : json(401, { error: 'sign in first' });
      if (!role) return json(401, { error: 'sign in first' });
      if (path === '/api/invoices' && req.method === 'POST') {
        let body: { customer?: unknown; total?: unknown };
        try {
          body = JSON.parse(raw) as typeof body;
        } catch {
          return json(400, { error: 'the body is not JSON' });
        }
        if (bugs.apiEmptyBodyCrashes && body.customer === undefined) return res.writeHead(500, { 'content-type': 'text/plain' }).end(STACK);
        if (typeof body.customer !== 'string' || !body.customer || body.customer.length > 200 || typeof body.total !== 'number') return json(400, { error: 'customer and total are required' });
        const invoice = { id: 100 + app.created.length, customer: body.customer, total: body.total };
        app.created.push(invoice);
        return json(201, invoice);
      }
      const one = /^\/api\/invoices\/([^/]+)$/.exec(path);
      if (one && req.method === 'GET') {
        if (!/^\d+$/.test(one[1]!)) return bugs.apiBadIdCrashes ? res.writeHead(500, { 'content-type': 'text/plain' }).end(STACK) : json(400, { error: 'the id must be a number' });
        const invoice = invoices.find((i) => i.id === Number(one[1]));
        return invoice ? json(200, invoice) : json(404, { error: 'no such invoice' });
      }
      return json(404, { error: 'no such endpoint' });
    }

    if (path === '/') return html(page('Welcome to Ledger', VISITOR_NAV, '<p>Ledger keeps a small team\'s invoices in one place.</p>'));
    if (path === '/login' && req.method === 'POST') {
      const form = new URLSearchParams(await readBody(req));
      if ((Object.keys(ACCOUNTS) as Role[]).some((r) => ACCOUNTS[r].email === form.get('email') && ACCOUNTS[r].password !== form.get('password'))) app.wrongPasswords++;
      const who = (Object.keys(ACCOUNTS) as Role[]).find((r) => ACCOUNTS[r].email === form.get('email') && (bugs.anyPassword || ACCOUNTS[r].password === form.get('password')));
      if (!who) return html(page('Sign in', VISITOR_NAV, `<p role="alert">Wrong email or password.</p>${loginForm}`), 401);
      const id = randomBytes(16).toString('hex');
      sessions.set(id, who);
      return res.writeHead(302, { location: '/dashboard', 'set-cookie': `sid=${id}; HttpOnly; Path=/; SameSite=Lax` }).end();
    }
    if (path === '/login') return html(page('Sign in', VISITOR_NAV, loginForm));
    if (path === '/logout') {
      app.logouts++;
      if (sid && !bugs.logoutKeepsSession) sessions.delete(sid);
      return res.writeHead(302, { location: '/', ...(bugs.logoutKeepsSession ? {} : { 'set-cookie': 'sid=; Max-Age=0; Path=/' }) }).end();
    }
    if (path === '/admin/users') {
      if (!role && !bugs.adminPageOpen) return toLogin();
      if (role === 'clerk' && !bugs.clerkSeesAdmin) return html(page('No access', navFor(role), '<p>Only an admin can open this page.</p>'), 403);
      return html(page('Users', role ? navFor(role) : VISITOR_NAV, `<table><tbody>${Object.values(ACCOUNTS).map((a) => `<tr><td>${a.email}</td></tr>`).join('')}</tbody></table>`));
    }
    if (!role) return ['/dashboard', '/invoices'].includes(path) || path.startsWith('/invoices/') ? toLogin() : html(page('Not found', VISITOR_NAV, '<p>No such page.</p>'), 404);
    if (path === '/dashboard') {
      const latest = invoices.at(-1)!;
      return html(page('Dashboard', navFor(role), `<p>Latest: <a href="/invoices/${latest.id}">Invoice ${latest.id}</a> — ${money(latest.total)}</p><p id="me"></p><script>fetch('/api/me').then((r) => r.json()).then((m) => { document.getElementById('me').textContent = 'Signed in as ' + m.role; });</script>`));
    }
    if (path === '/invoices') {
      const rows = invoices.map((i) => `<tr><td><a href="/invoices/${i.id}">Invoice ${i.id}</a></td><td>${i.customer}</td><td>${money(i.total)}</td></tr>`).join('');
      return html(page('Invoices', navFor(role), `<table><thead><tr><th>Invoice</th><th>Customer</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table><p id="count"></p><script>fetch('/api/invoices').then((r) => r.json()).then((d) => { document.getElementById('count').textContent = d.invoices.length + ' invoices'; });</script>`));
    }
    const one = /^\/invoices\/(\d+)$/.exec(path);
    const invoice = one ? invoices.find((i) => i.id === Number(one[1])) : undefined;
    if (invoice) {
      const shown = bugs.totalsDiffer && invoice.id === 8 ? 135 : invoice.total;
      return html(page(`Invoice ${invoice.id}`, navFor(role), `<p>Customer: ${invoice.customer}</p><p>Total: ${money(shown)}</p>`));
    }
    return html(page('Not found', navFor(role), '<p>No such page.</p>'), 404);
  };

  const server: Server = createServer((req, res) => {
    handle(req, res).catch((e: unknown) => res.writeHead(500).end(String(e)));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  app.base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  app.close = () => new Promise<void>((r) => server.close(() => r()));
  return app;
}

const loginForm = '<form method="post" action="/login"><p><label>Email <input name="email" type="email" autocomplete="username"></label></p><p><label>Password <input name="password" type="password" autocomplete="current-password"></label></p><button type="submit">Sign in</button></form>';

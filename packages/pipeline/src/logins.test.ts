import { MemoryInbox, vaultKeyFrom } from '@proov/auth-kit';
import { createDb, schema } from '@proov/db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { deleteLogin, detectLoginWall, drawPage, listLogins, loginsForScan, loginUrlProblem, openCredentials, openLogin, purgeExpiredLogins, ROLE_NAME, saveLogin } from './logins.js';
import { getOrCreateProject } from './project.js';
import { TEST_DB_URL } from './test-db.js';
import { customerTodos } from './todos.js';

const db = createDb(TEST_DB_URL);
const vk = vaultKeyFrom('unit-vault-key-0123456789abcdef0123');
const newProject = async () => (await getOrCreateProject(db, `https://logins-${Math.random().toString(36).slice(2)}.test/`)).projectId;

describe('loginUrlProblem', () => {
  const origin = 'https://www.shop.test';
  it('accepts the site and its subdomains over HTTPS', () => {
    expect(loginUrlProblem('https://shop.test/account/login', origin, { allowHttp: false })).toBeNull();
    expect(loginUrlProblem('https://accounts.shop.test/signin', origin, { allowHttp: false })).toBeNull();
  });
  it('refuses other sites, plain HTTP and passwords in the address', () => {
    expect(loginUrlProblem('https://evil.test/login', origin, { allowHttp: false })).toMatch(/must be on shop\.test/);
    expect(loginUrlProblem('https://shop.test.evil.test/login', origin, { allowHttp: false })).toMatch(/must be on shop\.test/);
    expect(loginUrlProblem('http://shop.test/login', origin, { allowHttp: false })).toMatch(/HTTPS/);
    expect(loginUrlProblem('http://shop.test/login', origin, { allowHttp: true })).toBeNull();
    expect(loginUrlProblem('https://me:pw@shop.test/login', origin, { allowHttp: false })).toMatch(/own fields/);
    expect(loginUrlProblem('/login', origin, { allowHttp: false })).toMatch(/full address/);
  });
  it('role names are short and plain, in any language', () => {
    for (const ok of ['customer', 'admin', 'Store staff', 'مدير', 'role_2']) expect(ROLE_NAME.test(ok), ok).toBe(true);
    for (const bad of ['', ' admin', '<b>x</b>', 'a'.repeat(31)]) expect(ROLE_NAME.test(bad), bad).toBe(false);
  });
});

describe('saved logins', () => {
  it('adds, replaces without retyping the password, and deletes', async () => {
    const projectId = await newProject();
    await expect(saveLogin(db, vk, projectId, { role: 'admin', loginUrl: 'https://x.test/login', username: 'a@x.test', keepDays: 30 })).rejects.toThrow(/password is required/);
    const first = await saveLogin(db, vk, projectId, { role: 'admin', loginUrl: 'https://x.test/login', username: 'a@x.test', password: 'pw-one', keepDays: 30 });
    await db.update(schema.siteLogins).set({ lastOk: true, lastMessage: 'Logged in' }).where(eq(schema.siteLogins.id, first.id));

    // Same role again without a password: the saved password stays; a new address resets the status.
    const second = await saveLogin(db, vk, projectId, { role: 'admin', loginUrl: 'https://x.test/signin', username: 'a@x.test', keepDays: null });
    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({ loginUrl: 'https://x.test/signin', lastOk: null, deleteAfter: null, passwordReadable: true });
    const [row] = await loginsForScan(db, projectId);
    expect(openLogin(row!, vk).password).toBe('pw-one');

    expect(await deleteLogin(db, projectId, first.id)).toBe(true);
    expect(await listLogins(db, projectId)).toEqual([]);
  });

  it('seals an authenticator setup key, keeps it when left out, and removes it on null', async () => {
    const projectId = await newProject();
    const key = 'JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP';
    await expect(saveLogin(db, vk, projectId, { role: 'staff', loginUrl: 'https://x.test/login', username: 's@x.test', password: 'pw', totp: 'nope', keepDays: 7 })).rejects.toThrow(
      /authenticator setup key/,
    );
    const saved = await saveLogin(db, vk, projectId, { role: 'staff', loginUrl: 'https://x.test/login', username: 's@x.test', password: 'pw', totp: key, keepDays: 7 });
    expect(saved.authenticator).toBe(true);
    const [row] = await loginsForScan(db, projectId);
    expect(JSON.stringify(row)).not.toContain('JBSWY3DP');
    expect(openLogin(row!, vk).totp).toEqual({ secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', algorithm: 'SHA1', digits: 6, period: 30 });

    expect((await saveLogin(db, vk, projectId, { role: 'staff', loginUrl: 'https://x.test/login', username: 's@x.test', keepDays: 7 })).authenticator).toBe(true);
    expect((await saveLogin(db, vk, projectId, { role: 'staff', loginUrl: 'https://x.test/login', username: 's@x.test', totp: null, keepDays: 7 })).authenticator).toBe(false);
    const [after] = await loginsForScan(db, projectId);
    expect(openLogin(after!, vk).totp).toBeUndefined();
  });

  it('email sign-in: no password needed, and the login reads the Proov inbox address', async () => {
    const projectId = await newProject();
    const saved = await saveLogin(db, vk, projectId, { role: 'member', loginUrl: 'https://x.test/signin', username: 'qa@inbox.test', emailLogin: true });
    expect(saved).toMatchObject({ emailLogin: true, lastOk: null });
    const [row] = await loginsForScan(db, projectId);
    expect(() => openLogin(row!, vk)).toThrow(/no test inbox/);
    const input = openLogin(row!, vk, { inbox: new MemoryInbox(), domain: 'inbox.test' });
    expect(input.password).toBe('');
    expect(input.mail?.address).toBe(`qa-${projectId.replace(/-/g, '').slice(0, 8)}-member@inbox.test`);
  });

  it('a saved session keeps only the site cookies, and switching it to a password needs the password', async () => {
    const projectId = await newProject();
    await expect(saveLogin(db, vk, projectId, { role: 'sso', kind: 'session', loginUrl: 'https://x.test/dashboard' })).rejects.toThrow(/paste the signed-in session/);
    const saved = await saveLogin(db, vk, projectId, { role: 'sso', kind: 'session', loginUrl: 'https://x.test/dashboard', session: 'sid=abc; theme=dark' });
    expect(saved).toMatchObject({ kind: 'session', username: 'saved session', emailLogin: false, authenticator: false });
    const [row] = await loginsForScan(db, projectId);
    expect(JSON.stringify(row)).not.toContain('sid=abc');
    expect(openCredentials(row!, vk)).toMatchObject({ kind: 'session', checkUrl: 'https://x.test/dashboard' });
    expect(() => openLogin(row!, vk)).toThrow(/saved session/);
    await expect(saveLogin(db, vk, projectId, { role: 'sso', kind: 'password', loginUrl: 'https://x.test/login', username: 'u' })).rejects.toThrow(/enter the password/);
    const switched = await saveLogin(db, vk, projectId, { role: 'sso', kind: 'password', loginUrl: 'https://x.test/login', username: 'u', password: 'pw' });
    expect(switched).toMatchObject({ kind: 'password', sessionExpiresAt: null });
  });

  it('editing without a keep period keeps the saved deletion date', async () => {
    const projectId = await newProject();
    const now = new Date('2026-10-29T00:00:00Z');
    const first = await saveLogin(db, vk, projectId, { role: 'ops', loginUrl: 'https://x.test/login', username: 'o', password: 'pw', keepDays: 7 }, now);
    const edited = await saveLogin(db, vk, projectId, { role: 'ops', loginUrl: 'https://x.test/login', username: 'o2' }, new Date('2026-10-30T00:00:00Z'));
    expect(edited.deleteAfter).toEqual(first.deleteAfter);
    const fresh = await saveLogin(db, vk, projectId, { role: 'new', loginUrl: 'https://x.test/login', username: 'n', password: 'pw' }, now);
    expect(fresh.deleteAfter).toEqual(new Date('2026-11-28T00:00:00Z')); // 30 days by default
  });

  it('says when a password was saved under another vault key', async () => {
    const projectId = await newProject();
    await saveLogin(db, vk, projectId, { role: 'customer', loginUrl: 'https://x.test/login', username: 'c@x.test', password: 'pw', keepDays: 7 });
    const [l] = await listLogins(db, projectId, vaultKeyFrom('a-different-key-0123456789abcdef'));
    expect(l?.passwordReadable).toBe(false);
  });

  it('deletes logins whose keep period ended, and never uses them', async () => {
    const projectId = await newProject();
    const now = new Date('2026-01-01T00:00:00Z');
    await saveLogin(db, vk, projectId, { role: 'short', loginUrl: 'https://x.test/login', username: 's', password: 'pw', keepDays: 1 }, now);
    await saveLogin(db, vk, projectId, { role: 'kept', loginUrl: 'https://x.test/login', username: 'k', password: 'pw', keepDays: null }, now);
    expect(await purgeExpiredLogins(db, { now: new Date('2026-01-01T12:00:00Z') })).toBe(0);
    expect((await loginsForScan(db, projectId)).map((l) => l.role)).toEqual(['kept']); // "short" expired long before today
  });
});

describe('detectLoginWall', () => {
  it('spots a site that opens with a login page (redirect or password field), and not an open one', async () => {
    const { createServer } = await import('node:http');
    const server = createServer((req, res) => {
      if (req.url === '/') return res.writeHead(302, { location: '/login?next=%2F' }).end();
      if (req.url?.startsWith('/login')) return res.writeHead(200, { 'content-type': 'text/html' }).end('<div id="app"></div>');
      if (req.url === '/portal') return res.writeHead(200, { 'content-type': 'text/html' }).end('<form><input name="u"><input type="password" name="p"></form>');
      if (req.url === '/app') return res.writeHead(200, { 'content-type': 'text/html' }).end('<div id="root"></div><script src="/main.js"></script>');
      if (req.url === '/news') return res.writeHead(200, { 'content-type': 'text/html' }).end(Array.from({ length: 8 }, (_, i) => `<a href="/news/${i}">Story ${i}</a>`).join(''));
      return res.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Open shop</h1>');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      const o = { trustTargets: true, userAgent: 'ProovBot/0.1' };
      expect(await detectLoginWall(`${base}/`, o)).toEqual({ loginWall: true, loginUrl: `${base}/login?next=%2F` });
      expect(await detectLoginWall(`${base}/portal`, o)).toEqual({ loginWall: true, loginUrl: `${base}/portal` });
      expect(await detectLoginWall(`${base}/shop`, o)).toEqual({ loginWall: false });
      // Private addresses are only checked in local development.
      expect(await detectLoginWall(`${base}/`, { ...o, trustTargets: false })).toEqual({ loginWall: false });
      // An app drawn by scripts (almost no links in its HTML) is drawn in a browser; one with links is not drawn at all.
      const drawn: string[] = [];
      const draw = async (url: string) => (drawn.push(url), url.endsWith('/app') ? { finalUrl: `${base}/app#/sign-in`, body: '<form><input type="email"><input type="password"></form>' } : { finalUrl: url, body: '<h1>Welcome</h1>' });
      expect(await detectLoginWall(`${base}/app`, { ...o, draw })).toEqual({ loginWall: true, loginUrl: `${base}/app#/sign-in` });
      expect(await detectLoginWall(`${base}/shop`, { ...o, draw })).toEqual({ loginWall: false });
      expect(await detectLoginWall(`${base}/news`, { ...o, draw })).toEqual({ loginWall: false });
      expect(drawn).toEqual([`${base}/app`, `${base}/shop`]);
      // No browser free: what the HTML shows is the answer.
      expect(await detectLoginWall(`${base}/app`, { ...o, draw: async () => null })).toEqual({ loginWall: false });
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

describe('drawPage', () => {
  it('draws what only scripts show: a sign-in form an app builds after loading', async () => {
    const { createServer } = await import('node:http');
    const server = createServer((_req, res) =>
      res.writeHead(200, { 'content-type': 'text/html' }).end('<div id="root"></div><script>document.getElementById("root").innerHTML = "<form><input type=email><input type=password></form>";</script>'),
    );
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
    try {
      const drawn = await drawPage(url, { allowPrivate: true });
      expect(drawn?.finalUrl).toBe(url);
      expect(drawn?.body).toContain('type="password"');
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  }, 60_000);
});

describe('to-dos for logins', () => {
  const base = { checklist: [], isFile: false, profile: { signals: { hasLoginForm: true } } };
  it('asks for a test login when the site has a login form and none was used', () => {
    expect(customerTodos({ ...base, coverage: {} }).map((t) => t.key)).toContain('test-account');
  });
  it('asks to fix a login that failed, not to add one', () => {
    const keys = customerTodos({ ...base, coverage: { logins: [{ role: 'admin', ok: false, message: 'Wrong password.' }] } }).map((t) => t.key);
    expect(keys).toContain('fix-login:admin');
    expect(keys).not.toContain('test-account');
  });
  it('does not ask again when a saved login could not be used (unverified site)', () => {
    const keys = customerTodos({ ...base, coverage: { verified: false, notCovered: ['Pages behind your "admin" test login — test logins are only used on sites whose owner is verified.'] } }).map((t) => t.key);
    expect(keys).toContain('verify-domain');
    expect(keys).not.toContain('test-account');
  });
});

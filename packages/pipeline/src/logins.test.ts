import { vaultKeyFrom } from '@proov/auth-kit';
import { createDb, schema } from '@proov/db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { deleteLogin, listLogins, loginsForScan, loginUrlProblem, openLogin, purgeExpiredLogins, ROLE_NAME, saveLogin } from './logins.js';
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

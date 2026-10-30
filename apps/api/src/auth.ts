// Proov's own sign-in: passwords hashed with scrypt (Node's own crypto, no extra dependency),
// sessions in an HttpOnly cookie whose random token is stored only as a SHA-256, one-time email
// links (verify the address, set a new password), and a limit on wrong passwords — the
// rate-limit check Proov runs on its customers' sites, applied to itself.

import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const scrypt = (password: string, salt: Buffer, keylen: number, opts: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scryptCb(password, salt, keylen, opts, (e, key) => (e ? reject(e) : resolve(key))));

// One of OWASP's scrypt settings: N=2^15 (32 MiB), r=8, p=3
// (cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html, scrypt).
const N = 32_768;
const R = 8;
const P = 3;
const KEYLEN = 32;
const MAXMEM = 64 * 1024 * 1024;

export const SESSION_COOKIE = 'proov_session';
export const SESSION_DAYS = 30;
/** Wrong passwords for one address before sign-in is refused, and for how long. */
export const SIGN_IN_FAILURES = 5;
export const SIGN_IN_LOCK_MINUTES = 15;
export const PASSWORD_MIN = 10;

/** "scrypt$N$r$p$salt$hash" (base64url). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize('NFKC'), salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return ['scrypt', N, R, P, salt.toString('base64url'), hash.toString('base64url')].join('$');
}

// Checked when there is no account or no password, so the answer takes as long either way.
const DUMMY = `scrypt$${N}$${R}$${P}$${Buffer.alloc(16).toString('base64url')}$${Buffer.alloc(KEYLEN).toString('base64url')}`;

export async function checkPassword(password: string, stored: string | null): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = (stored ?? DUMMY).split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64url');
  const got = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64url'), want.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: MAXMEM });
  return stored !== null && got.length === want.length && timingSafeEqual(got, want);
}

/** A random token for a cookie or an email link; only its SHA-256 is stored. */
export const newToken = () => randomBytes(32).toString('base64url');
export const sha256 = (token: string) => createHash('sha256').update(token).digest('hex');

/** The session cookie: HttpOnly, SameSite=Lax (cross-site writes carry no cookie), Secure when
 *  the dashboard is served over https. An empty token clears it. */
export function sessionCookie(token: string, secure: boolean): string {
  const age = token ? SESSION_DAYS * 86_400 : 0;
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
}

/** One cookie's value from a Cookie header. */
export function readCookie(header: string | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim() || null;
  }
  return null;
}

/** A plain check of an email address (the link we send proves it). */
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 254;

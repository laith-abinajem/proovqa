// Proov's own sign-in: passwords hashed with scrypt (Node's own crypto, no extra dependency),
// sessions in an HttpOnly cookie whose random token is stored only as a SHA-256, one-time email
// links (verify the address, set a new password), and a limit on wrong passwords — the
// rate-limit check Proov runs on its customers' sites, applied to itself.

import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { totpCode } from '@proov/auth-kit';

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

/** "Chrome 151 on Windows" from a User-Agent header, for a person's list of sessions and the
 *  new-sign-in email; the raw header (cut) when it is not one of the common browsers. Order
 *  matters: Edge and Opera also say "Chrome", and Chrome also says "Safari". */
const BROWSERS: [string, RegExp][] = [
  ['Edge', /Edg\/(\d+)/],
  ['Opera', /OPR\/(\d+)/],
  ['Firefox', /Firefox\/(\d+)/],
  ['Chrome', /Chrome\/(\d+)/],
  ['Safari', /Version\/(\d+)[\d.]* .*Safari/],
];
const SYSTEMS: [string, RegExp][] = [
  ['iOS', /iPhone|iPad/],
  ['Android', /Android/],
  ['Windows', /Windows/],
  ['macOS', /Mac OS X/],
  ['Linux', /Linux/],
];

export function deviceOf(ua: string | null | undefined): string {
  if (!ua) return 'an unknown browser';
  const browser = BROWSERS.map(([name, re]) => [name, re.exec(ua)?.[1]] as const).find(([, version]) => version);
  const os = SYSTEMS.find(([, re]) => re.test(ua))?.[0];
  return browser ? `${browser[0]} ${browser[1]}${os ? ` on ${os}` : ''}` : ua.slice(0, 80);
}

/** How often a password appears in Have I Been Pwned's list of breached passwords (NIST SP
 *  800-63B § 5.1.1.2 asks for this check). Only the first five characters of its SHA-1 leave the
 *  server (the k-anonymity range API, padded answers); null when the list cannot be asked, so an
 *  unreachable service never stops anyone choosing a password. */
export async function breachCount(password: string, f: typeof fetch = fetch): Promise<number | null> {
  const hash = createHash('sha1').update(password).digest('hex').toUpperCase();
  try {
    const res = await f(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, { headers: { 'add-padding': 'true', 'user-agent': 'Proov (proovqa.com)' }, signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    for (const line of (await res.text()).split('\n')) {
      const [suffix, n] = line.trim().split(':');
      if (suffix === hash.slice(5)) return Number(n);
    }
    return 0;
  } catch (e) {
    console.warn(`[auth] the breached-password list could not be asked: ${(e as Error).message}`);
    return null;
  }
}

// ---- two-step sign-in (authenticator apps, RFC 6238) -----------------------------------------

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP = { algorithm: 'SHA1', digits: 6, period: 30 } as const;
export const RECOVERY_CODES = 10;

/** A new authenticator secret: 20 random bytes in base32, what apps expect. */
export function newTotpSecret(): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of randomBytes(20)) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out;
}

/** The otpauth:// link an authenticator app reads (the same thing a QR code holds). */
export function otpauthUri(email: string, secret: string): string {
  return `otpauth://totp/${encodeURIComponent(`Proov:${email}`)}?secret=${secret}&issuer=Proov&algorithm=SHA1&digits=6&period=30`;
}

/** The 30-second step a code was made for, or null: the step now, one either side for a clock
 *  that is a little off, never a step at or before `lastStep` (a code is never accepted twice). */
export function totpStep(secret: string, code: string, lastStep: number | null, atMs = Date.now()): number | null {
  const typed = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(typed)) return null;
  const now = Math.floor(atMs / 1000 / TOTP.period);
  for (const step of [now, now - 1, now + 1]) {
    if (lastStep !== null && step <= lastStep) continue;
    const expected = totpCode({ secret, ...TOTP }, step * TOTP.period * 1000);
    if (expected.length === typed.length && timingSafeEqual(Buffer.from(expected), Buffer.from(typed))) return step;
  }
  return null;
}

/** Recovery codes, shown once ("ABCDE-FGHIJ"); only their SHA-256 is kept. */
export function newRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODES }, () => newTotpSecret().slice(0, 10).replace(/(.{5})/, '$1-'));
}

export const recoveryHash = (code: string) => sha256(code.toUpperCase().replace(/[^A-Z2-7]/g, ''));

// Authenticator-app codes (TOTP, RFC 6238) for test accounts with two-step login.
// The customer gives us the account's setup key — the text under the QR code, or the
// otpauth:// link inside it — and Proov makes the same 6-digit code the phone app would.
// The key is a credential: it is sealed in the vault like the password.

import { createHmac } from 'node:crypto';

export interface TotpConfig {
  /** The shared secret, base32 (RFC 4648), upper case without spaces or padding. */
  secret: string;
  algorithm: 'SHA1' | 'SHA256' | 'SHA512';
  digits: 6 | 7 | 8;
  /** Seconds each code is valid. */
  period: number;
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(text: string): Buffer | null {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  if (!clean || /[^A-Z2-7]/.test(clean)) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | BASE32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Read a setup key or an otpauth:// link. Returns the config, or a plain-language problem. */
export function parseTotp(input: string): TotpConfig | { error: string } {
  const raw = input.trim();
  let secret = raw;
  let algorithm: TotpConfig['algorithm'] = 'SHA1';
  let digits: TotpConfig['digits'] = 6;
  let period = 30;
  if (/^otpauth:/i.test(raw)) {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      return { error: 'the otpauth:// link could not be read' };
    }
    if (u.host.toLowerCase() !== 'totp') return { error: 'only time-based authenticator codes (otpauth://totp/…) are supported' };
    secret = u.searchParams.get('secret') ?? '';
    const alg = (u.searchParams.get('algorithm') ?? 'SHA1').toUpperCase();
    if (alg !== 'SHA1' && alg !== 'SHA256' && alg !== 'SHA512') return { error: `unsupported algorithm ${alg}` };
    algorithm = alg;
    const d = Number(u.searchParams.get('digits') ?? 6);
    if (d !== 6 && d !== 7 && d !== 8) return { error: 'codes must have 6, 7 or 8 digits' };
    digits = d;
    period = Number(u.searchParams.get('period') ?? 30);
    if (!Number.isInteger(period) || period < 10 || period > 300) return { error: 'the code period must be 10–300 seconds' };
  }
  const key = base32Decode(secret);
  if (!key) return { error: 'the setup key should be letters A–Z and digits 2–7 (spaces are fine)' };
  if (key.length < 10) return { error: 'the setup key is too short — copy all of it' };
  return { secret: secret.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, ''), algorithm, digits, period };
}

/** The code for a moment in time (default now). */
export function totpCode(cfg: TotpConfig, atMs = Date.now()): string {
  const key = base32Decode(cfg.secret);
  if (!key) throw new Error('invalid authenticator secret');
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(atMs / 1000 / cfg.period)));
  const mac = createHmac(cfg.algorithm.toLowerCase(), key).update(counter).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const bin = ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return String(bin % 10 ** cfg.digits).padStart(cfg.digits, '0');
}

/** Milliseconds until the current code expires. */
export function msLeftInWindow(cfg: TotpConfig, atMs = Date.now()): number {
  const periodMs = cfg.period * 1000;
  return periodMs - (atMs % periodMs);
}

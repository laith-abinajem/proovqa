import { describe, expect, it } from 'vitest';
import { msLeftInWindow, parseTotp, totpCode, type TotpConfig } from './totp.js';

// RFC 6238 Appendix B: the ASCII seed "1234567890…" per algorithm, 8 digits, 30 s.
const B32 = (ascii: string) => {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const b of Buffer.from(ascii)) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i < bits.length; i += 5) out += A[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
};
const seed = (n: number) => '1234567890'.repeat(Math.ceil(n / 10)).slice(0, n);
const RFC: [number, string, string, string][] = [
  [59, '94287082', '46119246', '90693936'],
  [1111111109, '07081804', '68084774', '25091201'],
  [1111111111, '14050471', '67062674', '99943326'],
  [1234567890, '89005924', '91819424', '93441116'],
  [2000000000, '69279037', '90698825', '38618901'],
  [20000000000, '65353130', '77737706', '47863826'],
];

describe('totpCode', () => {
  it('matches the RFC 6238 test vectors for SHA-1, SHA-256 and SHA-512', () => {
    const cfg = (algorithm: TotpConfig['algorithm'], bytes: number): TotpConfig => ({ secret: B32(seed(bytes)), algorithm, digits: 8, period: 30 });
    for (const [t, sha1, sha256, sha512] of RFC) {
      expect(totpCode(cfg('SHA1', 20), t * 1000), `SHA1 @${t}`).toBe(sha1);
      expect(totpCode(cfg('SHA256', 32), t * 1000), `SHA256 @${t}`).toBe(sha256);
      expect(totpCode(cfg('SHA512', 64), t * 1000), `SHA512 @${t}`).toBe(sha512);
    }
  });

  it('6-digit codes keep their leading zeros', () => {
    const cfg: TotpConfig = { secret: B32(seed(20)), algorithm: 'SHA1', digits: 6, period: 30 };
    expect(totpCode(cfg, 1111111109 * 1000)).toBe('081804');
  });

  it('knows how long the current code lasts', () => {
    const cfg: TotpConfig = { secret: B32(seed(20)), algorithm: 'SHA1', digits: 6, period: 30 };
    expect(msLeftInWindow(cfg, 59_000)).toBe(1000);
    expect(msLeftInWindow(cfg, 60_000)).toBe(30_000);
  });
});

describe('parseTotp', () => {
  it('reads a setup key as people copy it (spaces, lower case, padding)', () => {
    expect(parseTotp('jbsw y3dp ehpk 3pxp jbsw y3dp ehpk 3pxp')).toEqual({ secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', algorithm: 'SHA1', digits: 6, period: 30 });
    expect(parseTotp('JBSWY3DPEHPK3PXP====')).toMatchObject({ secret: 'JBSWY3DPEHPK3PXP' });
  });

  it('reads the otpauth:// link behind a QR code', () => {
    expect(parseTotp('otpauth://totp/Shop:admin%40shop.test?secret=JBSWY3DPEHPK3PXP&issuer=Shop&algorithm=SHA256&digits=8&period=60')).toEqual({
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA256',
      digits: 8,
      period: 60,
    });
  });

  it('explains what is wrong', () => {
    expect(parseTotp('not a key!')).toMatchObject({ error: expect.stringContaining('letters A–Z') });
    expect(parseTotp('JBSWY3DP')).toMatchObject({ error: expect.stringContaining('too short') });
    expect(parseTotp('otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP&counter=1')).toMatchObject({ error: expect.stringContaining('time-based') });
    expect(parseTotp('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=4')).toMatchObject({ error: expect.stringContaining('6, 7 or 8') });
  });
});

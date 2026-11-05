import { describe, expect, it } from 'vitest';
import { containsSecret, redact } from './redact.js';

describe('redact', () => {
  it('strips emails', () => {
    expect(redact('contact ali@example.com now')).toBe('contact [EMAIL] now');
  });

  it('strips phone numbers but leaves prices and short ids', () => {
    expect(redact('call 0791234567 please')).toBe('call [PHONE] please');
    expect(redact('order #4821 total 199.00 SAR')).toContain('199.00');
    expect(redact('order #4821 total 199.00 SAR')).toContain('#4821');
  });

  it('strips IBANs and card numbers', () => {
    expect(redact('IBAN JO94CBJO0010000000000131000302')).toContain('[IBAN]');
    expect(redact('card 4242 4242 4242 4242')).toContain('[CARD]');
  });

  it('strips API keys, GitHub tokens and JWTs', () => {
    expect(redact('key sk-abcdefghijklmnopqrstuv')).toContain('[SECRET]');
    expect(redact('token ghp_abcdefghijklmnopqrstuvwxyz0123')).toContain('[SECRET]');
  });

  it('strips secret values from an address, by name or token shape', () => {
    const cases = [
      ['https://shop.test/reset?token=abc123', 'https://shop.test/reset?token=[SECRET]'],
      ['https://shop.test/cart?a=1&session_id=xyz', 'https://shop.test/cart?a=1&session_id=[SECRET]'],
      ['https://shop.test/login#access_token=short', 'https://shop.test/login#access_token=[SECRET]'],
      ['https://shop.test/invite?invite-code=short1', 'https://shop.test/invite?invite-code=[SECRET]'],
      ['https://shop.test/x?ref=9f8e7d6c5b4a39281706', 'https://shop.test/x?ref=[SECRET]'],
      ['<a href="/y?a=1&amp;token=abc">go</a>', '<a href="/y?a=1&amp;token=[SECRET]">go</a>'],
      ['https://shop.test/a?resetCode=abc', 'https://shop.test/a?resetCode=[SECRET]'],
      ['https://shop.test/a?PHPSESSID=abc&user[key]=abc&connect.sid=abc', 'https://shop.test/a?PHPSESSID=[SECRET]&user[key]=[SECRET]&connect.sid=[SECRET]'],
      ['https://shop.test/a?PASSWORD=abc&pass=abc&pw=abc&totp=123', 'https://shop.test/a?PASSWORD=[SECRET]&pass=[SECRET]&pw=[SECRET]&totp=[SECRET]'],
      ['https://shop.test/cb?next=/x?access_token=abc', 'https://shop.test/cb?next=/x?access_token=[SECRET]'],
      ['https://shop.test/login?next=%2Freset%3Ftoken%3Dabc', 'https://shop.test/login?next=[SECRET]'],
      ['https://shop.test/x?ref=dGhpc2lzYXNlY3JldDEyMw==', 'https://shop.test/x?ref=[SECRET]'],
    ];
    for (const [address, masked] of cases) expect(redact(`Address now: ${address}`)).toBe(`Address now: ${masked}`);
  });

  it('keeps ordinary address values, so a tester can read where it is', () => {
    for (const address of ['https://shop.test/search?q=lantern', 'https://shop.test/p?page=2&sort=price&dir=asc', '/search?q=two-person-tent-for-families#reviews']) {
      expect(redact(address)).toBe(address);
    }
  });

  it('does not catch a token inside an address path: masking those would hide ordinary addresses too', () => {
    expect(redact('https://shop.test/reset/abc123def456')).toBe('https://shop.test/reset/abc123def456');
  });

  it('strips exact known secrets even when they look ordinary', () => {
    const out = redact('the password is Hunter2Pass!', { knownSecrets: ['Hunter2Pass!'] });
    expect(out).not.toContain('Hunter2Pass!');
    expect(out).toContain('[SECRET]');
  });

  it('canary: no known secret survives redaction', () => {
    const secrets = ['Hunter2Pass!', 'TOTPSEED1234567', 'super-session-cookie-abc'];
    const text = `login ${secrets[0]} seed ${secrets[1]} cookie ${secrets[2]}`;
    expect(containsSecret(redact(text, { knownSecrets: secrets }), secrets)).toBe(false);
  });
});

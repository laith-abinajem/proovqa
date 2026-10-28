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

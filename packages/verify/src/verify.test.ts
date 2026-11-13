import { describe, expect, it } from 'vitest';
import { generateToken } from './index.js';

describe('verification token', () => {
  it('generates a unique prefixed token', () => {
    expect(generateToken()).toMatch(/^proov-verify-[0-9a-f]{32}$/);
    expect(generateToken()).not.toBe(generateToken());
  });
});

import { describe, expect, it } from 'vitest';
import { buildInputs } from './index.js';

describe('buildInputs (ISTQB)', () => {
  it('always includes one valid value', () => {
    const inputs = buildInputs({ name: 'q', type: 'text' });
    expect(inputs.some((i) => i.class === 'valid' && i.expect === 'accept')).toBe(true);
  });

  it('adds empty + whitespace cases for a required field', () => {
    const inputs = buildInputs({ name: 'email', type: 'email', required: true });
    expect(inputs.some((i) => i.class === 'empty')).toBe(true);
    expect(inputs.some((i) => i.class === 'whitespace')).toBe(true);
  });

  it('does boundary value analysis on maxLength (max, max+1)', () => {
    const inputs = buildInputs({ name: 'name', type: 'text', maxLength: 10 });
    const atMax = inputs.find((i) => i.value === 'x'.repeat(10));
    const overMax = inputs.find((i) => i.value === 'x'.repeat(11));
    expect(atMax?.expect).toBe('accept');
    expect(overMax?.expect).toBe('reject');
  });

  it('does boundary analysis on numeric min/max', () => {
    const inputs = buildInputs({ name: 'qty', type: 'number', min: 1, max: 5 });
    expect(inputs.find((i) => i.value === '0')?.expect).toBe('reject');
    expect(inputs.find((i) => i.value === '6')?.expect).toBe('reject');
    expect(inputs.find((i) => i.value === '5')?.expect).toBe('accept');
  });

  it('adds a wrong-format case for email and rejects non-http urls', () => {
    expect(buildInputs({ name: 'e', type: 'email' }).some((i) => i.class === 'wrong-format')).toBe(true);
    expect(
      buildInputs({ name: 'u', type: 'url' }).some((i) => i.value.startsWith('javascript:') && i.expect === 'reject'),
    ).toBe(true);
  });

  it('always exercises Arabic, emoji and markup (escaping) inputs', () => {
    const classes = new Set(buildInputs({ name: 'x', type: 'text' }).map((i) => i.class));
    expect(classes.has('rtl')).toBe(true);
    expect(classes.has('unicode')).toBe(true);
    expect(classes.has('markup')).toBe(true);
  });
});

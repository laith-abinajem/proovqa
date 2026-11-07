import { describe, expect, it } from 'vitest';
import { writeEnvironment } from './writes.js';

describe('where test data may go', () => {
  it('only to a verified site whose place Scout did not hold, whatever the scan was set to', () => {
    expect(writeEnvironment('test', { verified: true, held: false })).toBe('test');
    expect(writeEnvironment('test', { verified: false, held: false })).toBe('production');
    expect(writeEnvironment('test', { verified: true, held: true })).toBe('production');
    expect(writeEnvironment('production', { verified: true, held: false })).toBe('production');
  });
});

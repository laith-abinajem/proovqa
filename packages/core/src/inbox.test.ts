import { describe, expect, it } from 'vitest';
import { inboxAddress } from './inbox.js';

const project = '7719c5d7-8afb-4080-b90e-56ba53325b1b';

describe('inboxAddress', () => {
  it('is readable for Latin role names and the same every time', () => {
    expect(inboxAddress(project, 'Store staff', 'inbox.proovqa.com')).toBe('qa-7719c5d7-store-staff@inbox.proovqa.com');
    expect(inboxAddress(project, 'Store staff', 'inbox.proovqa.com')).toBe(inboxAddress(project, 'Store staff', 'inbox.proovqa.com'));
  });
  it('gives role names in other scripts a short stable id', () => {
    const a = inboxAddress(project, 'مدير', 'inbox.proovqa.com');
    expect(a).toMatch(/^qa-7719c5d7-[0-9a-f]{8}@inbox\.proovqa\.com$/);
    expect(a).not.toBe(inboxAddress(project, 'موظف', 'inbox.proovqa.com'));
  });
  it('differs per site', () => {
    expect(inboxAddress('11111111-0000-4000-8000-000000000000', 'admin', 'x.test')).not.toBe(inboxAddress(project, 'admin', 'x.test'));
  });
});

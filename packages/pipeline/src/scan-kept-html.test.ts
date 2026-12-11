import { describe, expect, it } from 'vitest';
import { keptHtmlChecks } from './scan.js';

const shell = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>App</title></head><body><div id="root"></div><script src="/app.js"></script></body></html>';

describe('a page whose browser test failed', () => {
  it('is still checked on what was kept of it, unless the account was signed out there', () => {
    const at = { url: 'https://app.test/clients', locale: 'en' };
    expect(keptHtmlChecks(shell, at, {}).map((c) => c.title)).toContain('Page has no <h1>');
    expect(keptHtmlChecks(shell, at, { signedOut: true })).toEqual([]);
  });
});

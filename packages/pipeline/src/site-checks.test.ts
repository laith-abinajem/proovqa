import { describe, expect, it } from 'vitest';
import { certInfo } from './site-checks.js';

describe('the certificate a site shows', () => {
  it('is never asked of a private address or a name for this machine, outside local development', async () => {
    for (const host of ['127.0.0.1', '10.1.2.3', 'localhost', '[::1]']) {
      expect((await certInfo(host, false)).error, host).toMatch(/private or reserved address/);
    }
  });

  it('in local development it is asked of this machine like any other', async () => {
    expect((await certInfo('127.0.0.1', true)).error).not.toMatch(/private or reserved/);
  });
});

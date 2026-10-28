import { describe, expect, it } from 'vitest';
import { gatekeeperCheck, validateTargetUrl } from './index.js';

const fakeFetch = (status: number, body: string, url = 'https://shop.example.com/') =>
  (async () => ({ status, url, text: async () => body })) as unknown as typeof fetch;

describe('validateTargetUrl', () => {
  it('rejects non-http schemes and credentials', () => {
    expect(validateTargetUrl('javascript:alert(1)').ok).toBe(false);
    expect(validateTargetUrl('file:///etc/passwd').ok).toBe(false);
    expect(validateTargetUrl('https://user:pw@example.com').ok).toBe(false);
  });
  it('rejects private and metadata hosts', () => {
    expect(validateTargetUrl('http://169.254.169.254/latest').ok).toBe(false);
    expect(validateTargetUrl('http://127.0.0.1:8080').ok).toBe(false);
  });
  it('accepts a normal https URL', () => {
    expect(validateTargetUrl('https://example.com/path').ok).toBe(true);
  });
});

describe('gatekeeperCheck', () => {
  it('lets local files through without network', async () => {
    expect((await gatekeeperCheck('./bugzoo/p1-small/index.html')).verdict).toBe('safe');
  });

  it('refuses a metadata IP', async () => {
    const r = await gatekeeperCheck('http://169.254.169.254/');
    expect(r.verdict).toBe('unsafe');
  });

  it('marks a Cloudflare challenge as blocked (bot protection), not a bug', async () => {
    const r = await gatekeeperCheck('https://93.184.216.34/', {
      fetchImpl: fakeFetch(403, '<title>Just a moment...</title> cf-chl challenge-platform'),
    });
    expect(r.verdict).toBe('blocked');
    expect(r.reason).toBe('bot-protection');
  });

  it('reports a reachable site as safe with its final URL', async () => {
    const r = await gatekeeperCheck('https://93.184.216.34/', { fetchImpl: fakeFetch(200, '<html>ok</html>') });
    expect(r.verdict).toBe('safe');
    expect(r.https).toBe(true);
  });
});

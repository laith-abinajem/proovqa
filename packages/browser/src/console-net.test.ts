import { describe, expect, it } from 'vitest';
import { captureToCandidates, isExpectedFailure, resourceKey } from './console-net.js';
import type { PageCapture } from './session.js';

const capture = (failed: { url: string; status: number }[]): PageCapture => ({
  consoleErrors: [],
  pageErrors: [],
  failedRequests: failed,
  requests: [],
  mainStatus: 200,
  mainHeaders: {},
  network: [],
  console: [],
  api: [],
});

describe('network findings', () => {
  it('ignores bot-check probes that fail by design (Cloudflare Turnstile PAT 401)', () => {
    const url = 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/pat/a51d63b37f4d2891/1793226673668/e76c69762b43ccf9c57e826740d3d4cf/x';
    expect(isExpectedFailure(url)).toBe(true);
    expect(captureToCandidates(capture([{ url, status: 401 }]), 'https://shop.example.com/')).toEqual([]);
  });

  it('reports one finding for the same resource requested with different one-time tokens', () => {
    const a = 'https://cdn.example.net/assets/a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/app.js?v=1';
    const b = 'https://cdn.example.net/assets/f9e8d7c6b5a4f9e8d7c6b5a4f9e8d7c6/app.js?v=2';
    expect(resourceKey(a)).toBe(resourceKey(b));
    const c = captureToCandidates(capture([{ url: a, status: 404 }, { url: b, status: 404 }]), 'https://shop.example.com/');
    expect(c).toHaveLength(1);
    expect(c[0]!.locator).toBe('https://cdn.example.net/assets/:token/app.js');
  });

  it('still reports a real broken first-party script', () => {
    const c = captureToCandidates(capture([{ url: 'https://shop.example.com/js/app.js', status: 404 }]), 'https://shop.example.com/');
    expect(c[0]).toMatchObject({ ruleId: 'net-4xx', category: 'functional', severity: 'S3' });
  });
});

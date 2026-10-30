import { describe, expect, it } from 'vitest';
import { ciGate, PR_SUMMARY_MARK, prSummary, ProovApiError, ProovClient, type ScanDetail } from './index.js';

const detail = (verdict: ScanDetail['scan']['verdict'], findings: Partial<ScanDetail['findings'][number]>[]): ScanDetail => ({
  scan: { id: 's', status: 'done', verdict, verdictReasons: ['Blocking check failed: https.'], target: 'x', error: null, progress: null, scores: null, coverage: null },
  findings: findings.map((f, i) => ({ id: `f${i}`, severity: 'S3', category: 'seo', title: `bug ${i}`, url: 'u', fixHint: 'h', ...f })),
  pages: [],
});

describe('ciGate', () => {
  it('fails on not-ready by default semantics', () => {
    expect(ciGate(detail('not-ready', []), 'not-ready')).toMatchObject({ failed: true });
    expect(ciGate(detail('ready-with-risks', []), 'not-ready')).toMatchObject({ failed: false });
  });
  it('fails on open bugs at or above the threshold only', () => {
    const d = detail('ready-with-risks', [{ severity: 'S3' }, { severity: 'S2', customerStatus: 'accepted-risk' }, { severity: 'S1', type: 'needs-review' }]);
    expect(ciGate(d, 'S2').failed).toBe(false); // the S2 is an accepted risk, the S1 is not a verified bug
    expect(ciGate(d, 'S3').failed).toBe(true);
    expect(ciGate(d, 'never').failed).toBe(false);
  });
});

describe('ProovClient', () => {
  it('sends presets and surfaces API errors with the server message', async () => {
    const calls: { url: string; body: string | undefined }[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body as string | undefined });
      if (url.endsWith('/api/scans')) return new Response(JSON.stringify({ scanId: 'abc' }), { status: 200 });
      return new Response(JSON.stringify({ error: 'scan not found' }), { status: 404 });
    }) as unknown as typeof fetch;
    const c = new ProovClient('http://localhost:3001/', fake);
    expect(await c.startScan('https://shop.sa', { preset: 'quick' })).toBe('abc');
    expect(JSON.parse(calls[0]!.body!)).toEqual({ target: 'https://shop.sa', maxPages: 10, maxFullPages: 3, lightBrowser: false, engines: [] });
    await c.startScan('https://shop.sa', { preset: 'deep' });
    expect(JSON.parse(calls[1]!.body!)).toMatchObject({ maxPages: 150, engines: ['webkit', 'firefox'] });
    await expect(c.getScan('nope')).rejects.toThrow(ProovApiError);
    await expect(c.getScan('nope')).rejects.toThrow('scan not found');
  });

  it('sends the API key, and a refused sign-in names PROOV_API_KEY', async () => {
    const seen: (string | null)[] = [];
    const fake = (async (_url: string, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get('authorization'));
      return new Response(JSON.stringify({ error: 'sign in first' }), { status: 401 });
    }) as unknown as typeof fetch;
    await expect(new ProovClient('http://localhost:3001', fake).getScan('s')).rejects.toThrow('set PROOV_API_KEY');
    await expect(new ProovClient('http://localhost:3001', fake, 'proov_abc').getScan('s')).rejects.toThrow('unknown or was revoked');
    expect(seen).toEqual([null, 'Bearer proov_abc']);
  });

  it('times out waiting for a scan that never finishes', async () => {
    const fake = (async () =>
      new Response(JSON.stringify({ scan: { status: 'running', progress: { message: 'Checking 3/9' } }, findings: [], pages: [] }), { status: 200 })) as unknown as typeof fetch;
    const c = new ProovClient('http://x', fake);
    await expect(c.waitForScan('s', { timeoutMs: 1, pollMs: 1 })).rejects.toThrow('Checking 3/9');
  });
});

describe('prSummary', () => {
  it('starts with its mark, and what the page wrote cannot mention people or link issues', () => {
    const d = detail('not-ready', [{ severity: 'S2', title: 'Control does nothing when clicked: "Ask @octocat about #1"', type: 'bug' }]);
    const md = prSummary(d, { reportUrl: 'http://proov.local/r', gate: ciGate(d, 'S2') });
    expect(md.split('\n')[0]).toBe(PR_SUMMARY_MARK);
    expect(md).not.toMatch(/@octocat|#1\b/);
    expect(md).toContain('Ask @\u2060octocat about #\u20601');
  });
});

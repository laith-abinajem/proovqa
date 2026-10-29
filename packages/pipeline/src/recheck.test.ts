import { describe, expect, it } from 'vitest';
import type { DetectorCandidate } from '@proov/detectors';
import { recheckFailedResources } from './recheck.js';

const failed = (url: string, status: number): DetectorCandidate => ({
  detector: 'network',
  ruleId: status >= 500 ? 'net-5xx' : 'net-4xx',
  category: 'functional',
  severity: 'S2',
  oracle: 'purpose',
  deterministic: true,
  title: `First-party resource failed (${status}): ${url}`,
  locator: url,
  detail: url,
});

describe('recheckFailedResources', () => {
  it('sends a file that works on a second try to needs review, and confirms one that still fails', async () => {
    const flaky = failed('https://shop.sa/cdn/app.css', 502);
    const broken = failed('https://shop.sa/cdn/gone.js', 404);
    const fetchImpl = (async (url: string) => new Response('', { status: url.endsWith('app.css') ? 200 : 404 })) as unknown as typeof fetch;
    await recheckFailedResources([flaky, broken], { userAgent: 'ProovBot/0.1', fetchImpl });
    expect(flaky.needsReview).toBe(true);
    expect(flaky.title).toMatch(/^Intermittent: /);
    expect(broken.needsReview).toBeUndefined();
    expect(broken.reproductions).toBe(2);
  });

  it('leaves third-party failures alone', async () => {
    const third = { ...failed('https://cdn.other.com/x.js', 404), category: 'content' as const };
    let calls = 0;
    await recheckFailedResources([third], { userAgent: 'x', fetchImpl: (async () => (calls++, new Response(''))) as unknown as typeof fetch });
    expect(calls).toBe(0);
  });
});

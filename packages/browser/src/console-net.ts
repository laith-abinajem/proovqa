// Turn captured console errors and failed first-party requests into candidates.

import type { DetectorCandidate } from './browser-types.js';
import type { PageCapture } from './session.js';

export function captureToCandidates(capture: PageCapture, pageUrl: string): DetectorCandidate[] {
  const out: DetectorCandidate[] = [];
  const host = (() => {
    try {
      return new URL(pageUrl).host;
    } catch {
      return '';
    }
  })();

  for (const e of capture.pageErrors) {
    out.push({
      detector: 'console',
      ruleId: 'js-uncaught-error',
      category: 'functional',
      severity: 'S3',
      oracle: 'purpose',
      deterministic: true,
      title: `Uncaught JavaScript error: ${e.slice(0, 120)}`,
      locator: 'page',
    });
  }

  for (const r of capture.failedRequests) {
    const sameHost = host && r.url.includes(host);
    // 403/429 are usually bot protection, not a broken resource.
    if (r.status === 403 || r.status === 429) continue;
    out.push({
      detector: 'network',
      ruleId: r.status >= 500 ? 'net-5xx' : 'net-4xx',
      category: sameHost ? 'functional' : 'content',
      severity: sameHost && r.status >= 500 ? 'S2' : 'S3',
      oracle: 'purpose',
      deterministic: true,
      title: `${sameHost ? 'First-party' : 'Third-party'} request failed (${r.status}): ${r.url.slice(0, 90)}`,
      locator: r.url,
    });
  }

  return out;
}

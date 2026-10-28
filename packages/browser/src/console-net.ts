// Turn captured console errors, failed first-party requests and mixed content into candidates.

import type { DetectorCandidate } from './browser-types.js';
import type { PageCapture } from './session.js';

export function captureToCandidates(capture: PageCapture, pageUrl: string): DetectorCandidate[] {
  const out: DetectorCandidate[] = [];
  const host = (() => {
    try {
      return new URL(pageUrl).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  })();

  for (const e of [...new Set(capture.pageErrors)].slice(0, 10)) {
    out.push({
      detector: 'console',
      ruleId: 'js-uncaught-error',
      category: 'functional',
      severity: 'S3',
      oracle: 'purpose',
      deterministic: true,
      title: `Uncaught JavaScript error: ${e.slice(0, 120)}`,
      locator: 'page',
      detail: e.slice(0, 500),
    });
  }

  const seen = new Set<string>();
  for (const r of capture.failedRequests) {
    if (seen.has(r.url)) continue;
    seen.add(r.url);
    // 403/429 are usually bot protection, not a broken resource.
    if (r.status === 403 || r.status === 429) continue;
    if (r.url === pageUrl) continue; // the page's own status is reported separately
    let sameHost = false;
    try {
      sameHost = !!host && new URL(r.url).hostname.replace(/^www\./, '').endsWith(host);
    } catch {
      /* ignore */
    }
    out.push({
      detector: 'network',
      ruleId: r.status >= 500 ? 'net-5xx' : 'net-4xx',
      category: sameHost ? 'functional' : 'content',
      severity: sameHost && r.status >= 500 ? 'S2' : sameHost ? 'S3' : 'S4',
      oracle: 'purpose',
      deterministic: true,
      title: `${sameHost ? 'First-party' : 'Third-party'} resource failed (${r.status}): ${r.url.slice(0, 100)}`,
      locator: r.url,
    });
  }

  // Mixed content: http resources on an https page.
  if (pageUrl.startsWith('https://')) {
    const mixed = [...new Set(capture.requests.filter((q) => q.url.startsWith('http://')).map((q) => q.url))];
    if (mixed.length) {
      out.push({
        detector: 'network',
        ruleId: 'sec-mixed-content',
        category: 'security',
        severity: 'S3',
        oracle: 'standards',
        deterministic: true,
        title: `Mixed content: ${mixed.length} resource(s) loaded over insecure http on an https page`,
        locator: mixed[0]!,
        detail: mixed.slice(0, 5).join('\n'),
      });
    }
  }

  return out;
}

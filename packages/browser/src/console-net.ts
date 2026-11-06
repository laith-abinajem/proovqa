// Turn captured console errors, failed first-party requests and mixed content into candidates.

import type { DetectorCandidate } from './browser-types.js';
import type { PageCapture } from './session.js';

// Requests that fail by design: bot-check / CAPTCHA flows answer some probes with 401/400
// (Cloudflare Turnstile's Private Access Token probe returns 401 when the browser has no token).
const EXPECTED_FAILURES = [/\/cdn-cgi\/challenge-platform\//, /^https:\/\/challenges\.cloudflare\.com\//, /^https:\/\/(www\.)?(google\.com|recaptcha\.net)\/recaptcha\//, /^https:\/\/[\w.-]*hcaptcha\.com\//];

export function isExpectedFailure(url: string): boolean {
  return EXPECTED_FAILURES.some((re) => re.test(url));
}

/** Same resource, different one-time tokens → one finding: drop the query and long token-like path segments. */
export function resourceKey(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname
      .split('/')
      .map((seg) => (seg.length > 24 && /[0-9]/.test(seg) ? ':token' : seg))
      .join('/');
    return `${u.origin}${path}`;
  } catch {
    return url;
  }
}

export function captureToCandidates(capture: PageCapture, pageUrl: string, signedIn = false): DetectorCandidate[] {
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
    const key = resourceKey(r.url);
    if (seen.has(key)) continue;
    seen.add(key);
    // 403/429 are usually bot protection, not a broken resource.
    if (r.status === 403 || r.status === 429) continue;
    if (isExpectedFailure(r.url)) continue;
    if (r.url === pageUrl) continue; // the page's own status is reported separately
    let sameHost = false;
    try {
      sameHost = !!host && new URL(r.url).hostname.replace(/^www\./, '').endsWith(host);
    } catch {
      /* ignore */
    }
    // A visitor's page asking its own API "am I signed in?" gets a 401 by design; a signed-in page does not.
    const asked = capture.requests.some((q) => q.url === r.url && (q.resourceType === 'fetch' || q.resourceType === 'xhr'));
    if (r.status === 401 && sameHost && asked && !signedIn) continue;
    out.push({
      detector: 'network',
      ruleId: r.status >= 500 ? 'net-5xx' : 'net-4xx',
      category: sameHost ? 'functional' : 'content',
      severity: sameHost && r.status >= 500 ? 'S2' : sameHost ? 'S3' : 'S4',
      oracle: 'purpose',
      deterministic: true,
      title: `${sameHost ? 'First-party' : 'Third-party'} resource failed (${r.status}): ${key.slice(0, 100)}`,
      locator: key,
      detail: r.url.slice(0, 500),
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

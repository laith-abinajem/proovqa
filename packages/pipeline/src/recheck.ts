// Reproduce before reporting: a first-party file that failed while a page loaded is fetched once
// more. If it works now, the failure was intermittent (a CDN hiccup, a deploy in progress) — that
// goes to "Needs review" instead of being reported as a broken file.

import type { DetectorCandidate } from '@proov/detectors';

const NETWORK_RULES = new Set(['net-4xx', 'net-5xx']);

export async function recheckFailedResources<T extends DetectorCandidate>(
  cands: T[],
  opts: { userAgent: string; fetchImpl?: typeof fetch; max?: number },
): Promise<void> {
  const doFetch = opts.fetchImpl ?? fetch;
  const targets = new Map<string, T[]>();
  for (const c of cands) {
    if (!NETWORK_RULES.has(c.ruleId) || c.category !== 'functional') continue; // first-party only
    const url = (c.detail ?? '').split('\n')[0]!.trim();
    if (!/^https?:\/\//i.test(url)) continue;
    targets.set(url, [...(targets.get(url) ?? []), c]);
  }
  for (const [url, list] of [...targets].slice(0, opts.max ?? 20)) {
    let status = 0;
    try {
      const res = await doFetch(url, { headers: { 'user-agent': opts.userAgent }, redirect: 'follow', signal: AbortSignal.timeout(15_000) });
      status = res.status;
      await res.body?.cancel();
    } catch {
      status = 0; // still failing (network error) — the original finding stands
    }
    for (const c of list) {
      if (status > 0 && status < 400) {
        c.needsReview = true;
        c.title = `Intermittent: ${c.title}`;
        c.detail = `${c.detail ?? url}\nFailed while the page loaded, worked when Proov fetched it again (HTTP ${status}).`;
      } else {
        c.reproductions = Math.max(c.reproductions ?? 1, 2);
      }
    }
  }
}

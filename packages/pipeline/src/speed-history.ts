// Page speed against the site's own past (rulebook § 7: one lab run is never a regression on its
// own). Each page is compared with the median of the same page in up to three earlier scans:
// "slower than usual" when the largest contentful paint grew by more than half and by over a
// second, "heavier than usual" when the page weight grew by more than half and by over 500 KB.
// Both are observations — the owner decides whether the change was worth it.

import type { DetectorCandidate } from '@proov/browser';

export interface PageSpeed {
  url: string;
  role?: string;
  metrics: { lcp?: number; bytes?: number } | null;
}

export interface SpeedChange {
  candidate: DetectorCandidate;
  url: string;
  role?: string;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : null;
};
const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const kb = (b: number) => (b >= 1_000_000 ? `${(b / 1_000_000).toFixed(1)} MB` : `${Math.round(b / 1000)} KB`);

/** `earlier` holds the same pages from up to three previous scans. */
export function speedChanges(now: PageSpeed[], earlier: PageSpeed[]): SpeedChange[] {
  const key = (p: PageSpeed) => `${p.role ?? ''} ${p.url}`;
  const past = new Map<string, PageSpeed[]>();
  for (const p of earlier) past.set(key(p), [...(past.get(key(p)) ?? []), p]);
  const out: SpeedChange[] = [];
  for (const p of now) {
    const before = past.get(key(p)) ?? [];
    if (!p.metrics || !before.length) continue;
    const at = { url: p.url, ...(p.role ? { role: p.role } : {}) };
    const usualLcp = median(before.flatMap((b) => (b.metrics?.lcp ? [b.metrics.lcp] : [])));
    const lcp = p.metrics.lcp;
    if (usualLcp && lcp && lcp > usualLcp * 1.5 && lcp - usualLcp > 1000) {
      out.push({
        ...at,
        candidate: {
          detector: 'speed-history',
          ruleId: 'perf-slower-than-usual',
          category: 'performance',
          severity: 'S4',
          oracle: 'history',
          deterministic: false,
          observation: true,
          title: 'Page is slower than in earlier scans',
          locator: 'page',
          detail: `Largest contentful paint ${sec(lcp)} now; usually ${sec(usualLcp)} (median of the last ${before.length} scan(s), lab). A one-off can be noise — if it shows again, look at what changed on this page.`,
        },
      });
    }
    const usualBytes = median(before.flatMap((b) => (b.metrics?.bytes ? [b.metrics.bytes] : [])));
    const bytes = p.metrics.bytes;
    if (usualBytes && bytes && bytes > usualBytes * 1.5 && bytes - usualBytes > 500_000) {
      out.push({
        ...at,
        candidate: {
          detector: 'speed-history',
          ruleId: 'perf-heavier-than-usual',
          category: 'performance',
          severity: 'S4',
          oracle: 'history',
          deterministic: true,
          observation: true,
          title: 'Page is much heavier than in earlier scans',
          locator: 'page',
          detail: `The page now downloads ${kb(bytes)}; usually ${kb(usualBytes)} (median of the last ${before.length} scan(s)). New large images, videos or scripts are the usual cause.`,
        },
      });
    }
  }
  return out;
}

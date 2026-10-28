// Performance (lab) — Core Web Vitals measured in the page with PerformanceObserver, plus
// TTFB, page weight and request count. Lab numbers from one run on our machine: reported as
// "lab", capped at S3, never a regression on their own (rulebook § 7).

import type { Page } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';

export interface PerfMetrics {
  lcp: number; // ms
  cls: number;
  ttfb: number; // ms
  domContentLoaded: number; // ms
  load: number; // ms
  bytes: number;
  requests: number;
}

const collectMetrics = inPage(
  () =>
    new Promise<PerfMetrics>((resolve) => {
      let lcp = 0;
      let cls = 0;
      try {
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) {
            const x = e as PerformanceEntry & { renderTime?: number; loadTime?: number };
            lcp = Math.max(lcp, x.renderTime || x.loadTime || e.startTime);
          }
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch {
        /* unsupported */
      }
      try {
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) {
            const x = e as PerformanceEntry & { value: number; hadRecentInput: boolean };
            if (!x.hadRecentInput) cls += x.value;
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {
        /* unsupported */
      }
      setTimeout(() => {
        const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
        const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
        const bytes = (nav?.transferSize ?? 0) + res.reduce((s, r) => s + (r.transferSize || 0), 0);
        resolve({
          lcp: Math.round(lcp),
          cls: Math.round(cls * 1000) / 1000,
          ttfb: Math.round(nav?.responseStart ?? 0),
          domContentLoaded: Math.round(nav?.domContentLoadedEventEnd ?? 0),
          load: Math.round(nav?.loadEventEnd ?? 0),
          bytes,
          requests: res.length + 1,
        });
      }, 1500);
    }),
);

export async function measurePerformance(page: Page): Promise<PerfMetrics> {
  return page.evaluate(collectMetrics);
}

export function perfCandidates(m: PerfMetrics): DetectorCandidate[] {
  const out: DetectorCandidate[] = [];
  const add = (ruleId: string, severity: 'S3' | 'S4', title: string) =>
    out.push({ detector: 'performance', ruleId, category: 'performance', severity, oracle: 'standards', deterministic: true, title, locator: 'page' });

  if (m.lcp > 4000) add('perf-lcp-poor', 'S3', `Main content is slow to appear (LCP ${(m.lcp / 1000).toFixed(1)}s, lab; good ≤ 2.5s)`);
  else if (m.lcp > 2500) add('perf-lcp-needs-improvement', 'S4', `Main content could appear faster (LCP ${(m.lcp / 1000).toFixed(1)}s, lab; good ≤ 2.5s)`);

  if (m.cls > 0.25) add('perf-cls-poor', 'S3', `Layout jumps while loading (CLS ${m.cls}, lab; good ≤ 0.1)`);
  else if (m.cls > 0.1) add('perf-cls-needs-improvement', 'S4', `Some layout shift while loading (CLS ${m.cls}, lab; good ≤ 0.1)`);

  if (m.ttfb > 1800) add('perf-ttfb-slow', 'S4', `Server responds slowly (TTFB ${(m.ttfb / 1000).toFixed(1)}s, lab)`);
  if (m.bytes > 5_000_000) add('perf-page-heavy', 'S3', `Very heavy page (${(m.bytes / 1_000_000).toFixed(1)} MB transferred)`);
  else if (m.bytes > 3_000_000) add('perf-page-heavy', 'S4', `Heavy page (${(m.bytes / 1_000_000).toFixed(1)} MB transferred)`);
  if (m.requests > 150) add('perf-many-requests', 'S4', `Many network requests (${m.requests})`);
  return out;
}

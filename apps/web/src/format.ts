// Small display helpers (pure, unit-tested).

export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function duration(fromIso: string | null | undefined, toIso: string | null | undefined, now = Date.now()): string {
  if (!fromIso) return '—';
  const sec = Math.max(0, Math.round(((toIso ? new Date(toIso).getTime() : now) - new Date(fromIso).getTime()) / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  return m < 60 ? `${m}m ${String(sec % 60).padStart(2, '0')}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** "https://www.shop.com/a/b?x" → "shop.com/a/b" (for dense lists). */
export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '');
    return u.hostname.replace(/^www\./, '') + path;
  } catch {
    return url;
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** The saved site a typed scan address belongs to (same host, "www." ignored), if any. */
export function siteFor<T extends { origin: string | null }>(target: string, sites: T[]): T | null {
  const t = target.trim();
  if (!/^https?:\/\//i.test(t)) return null;
  const host = hostOf(t);
  return sites.find((s) => !!s.origin && /^https?:/.test(s.origin) && hostOf(s.origin) === host) ?? null;
}

export const VERDICT_LABEL: Record<string, string> = {
  ready: 'Ready',
  'ready-with-risks': 'Ready with risks',
  'not-ready': 'Not ready',
  running: 'Running',
  queued: 'Queued',
  failed: 'Failed',
  partial: 'Partial',
};

export const CATEGORY_LABEL: Record<string, string> = {
  functional: 'Functional',
  accessibility: 'Accessibility',
  performance: 'Performance',
  security: 'Security',
  seo: 'SEO',
  responsive: 'Mobile & responsive',
  content: 'Content',
  visual: 'Visual',
  'rtl-i18n': 'Arabic / RTL',
  compromise: 'Compromise',
  api: 'API',
  privacy: 'Privacy',
};

export const SEVERITY_LABEL: Record<string, string> = { S1: 'Blocker', S2: 'Critical', S3: 'Major', S4: 'Minor' };

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** One-line verdict headline (deterministic), e.g. "2 problems block going live · 38 of 40 pages tested". */
export function verdictHeadline(input: {
  verdict: string | null;
  openBySeverity: Record<string, number>;
  failedBlocking: number;
  notTestableBlocking: number;
  pagesTested: number;
  pagesTotal: number;
}): string {
  const pages = input.pagesTotal > input.pagesTested ? `${input.pagesTested} of ${input.pagesTotal} pages tested` : `${input.pagesTested} pages tested`;
  const s1 = input.openBySeverity['S1'] ?? 0;
  const s2 = input.openBySeverity['S2'] ?? 0;
  if (input.verdict === 'not-ready') {
    const n = s1 + input.failedBlocking;
    return `${plural(n, 'problem')} ${n === 1 ? 'blocks' : 'block'} going live · ${pages}`;
  }
  if (input.verdict === 'ready-with-risks') {
    const parts = [s2 ? `${plural(s2, 'critical bug')} to fix` : null, input.notTestableBlocking ? `${plural(input.notTestableBlocking, 'key check')} not tested yet` : null].filter(Boolean);
    return `${parts.length ? parts.join(' · ') : 'Minor risks to review'} · ${pages}`;
  }
  return `Ready to go live · ${pages}`;
}

// Report renderer — turns a scan's structured result into a bilingual, self-contained HTML
// report. Deterministic (no model): the model only writes summaries elsewhere. ALL dynamic
// text from the scanned site is HTML-escaped — the "no raw site content in our UI" rule.

import type { Severity, Verdict } from '@proov/core';
import { toStylesheet } from '@proov/tokens';

export interface ReportFinding {
  severity: Severity;
  title: string;
  url: string;
  oracle: string;
  category: string;
  fixHint: string;
}

export interface ReportData {
  target: string;
  scanDate: string;
  verdict: Verdict;
  verdictReasons: string[];
  findings: ReportFinding[];
  coverage: { pagesTested: number; pagesTotal: number; notCovered: string[] };
}

export type ReportLang = 'en' | 'ar';

/** Escape text before it goes into HTML. Prevents stored XSS from scanned-site content. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const T = {
  en: {
    verdict: { ready: 'Ready', 'ready-with-risks': 'Ready with risks', 'not-ready': 'Not ready' },
    findings: 'Verified findings',
    coverage: 'Coverage',
    pagesTested: 'Pages tested',
    notCovered: 'Not covered',
    disclaimer: 'A readiness review, not a guarantee.',
    fix: 'Fix',
  },
  ar: {
    verdict: { ready: 'جاهز', 'ready-with-risks': 'جاهز مع مخاطر', 'not-ready': 'غير جاهز' },
    findings: 'ملاحظات مؤكدة',
    coverage: 'التغطية',
    pagesTested: 'الصفحات المفحوصة',
    notCovered: 'غير مُغطّى',
    disclaimer: 'مراجعة جاهزية، وليست ضماناً.',
    fix: 'الإصلاح',
  },
} as const;

const verdictColorVar: Record<Verdict, string> = {
  ready: 'var(--verdict-ready)',
  'ready-with-risks': 'var(--verdict-risks)',
  'not-ready': 'var(--verdict-not-ready)',
};

export function renderReportHtml(data: ReportData, lang: ReportLang = 'en'): string {
  const t = T[lang];
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const fam = lang === 'ar' ? 'var(--font-arabic)' : 'var(--font-sans)';

  const findingsHtml = data.findings
    .map(
      (f) => `
      <div class="fp">
        <span class="sev s${f.severity[1]}">${escapeHtml(f.severity)}</span>
        <div class="fb">
          <div class="ft">${escapeHtml(f.title)}</div>
          <div class="fm">${escapeHtml(f.url)} · ${escapeHtml(f.category)} · oracle: ${escapeHtml(f.oracle)}</div>
          <div class="fx"><b>${t.fix}:</b> ${escapeHtml(f.fixHint)}</div>
        </div>
      </div>`,
    )
    .join('');

  const notCovered = data.coverage.notCovered.map((n) => escapeHtml(n)).join(' · ') || '—';

  return `<!doctype html>
<html lang="${lang}" dir="${dir}" data-theme="dark">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Proov — ${escapeHtml(data.target)}</title>
<style>
${toStylesheet()}
body{background:var(--bg);color:var(--text);font-family:${fam};margin:0;padding:24px;line-height:1.55}
.wrap{max-width:820px;margin:0 auto}
.verdict{display:inline-flex;align-items:center;gap:9px;font-weight:700;font-size:20px;padding:9px 16px;border-radius:12px;
  color:${verdictColorVar[data.verdict]};border:1px solid ${verdictColorVar[data.verdict]}}
.meta{color:var(--text-muted);font-size:13px;margin:10px 0 24px}
.sec-title{font-size:12px;text-transform:uppercase;letter-spacing:.1em;color:var(--text-faint);margin:28px 0 12px}
.fp{display:flex;gap:12px;padding:14px 0;border-top:1px solid var(--border)}
.fb{flex:1}.ft{font-weight:600}.fm{color:var(--text-muted);font-size:12.5px;margin-top:3px}
.fx{color:var(--text-faint);font-size:12.5px;margin-top:6px}
.sev{font-weight:700;font-size:11px;color:#fff;border-radius:6px;padding:3px 8px;height:fit-content}
.s1{background:var(--severity-s1)}.s2{background:var(--severity-s2)}.s3{background:var(--severity-s3);color:#1b1b1b}.s4{background:var(--severity-s4)}
.reasons{color:var(--text-muted);font-size:14px;margin-top:12px}
.note{color:var(--text-faint);font-size:12px;margin-top:28px}
</style></head>
<body><div class="wrap">
  <div class="verdict">● ${t.verdict[data.verdict]}</div>
  <div class="meta">${escapeHtml(data.target)} · ${escapeHtml(data.scanDate)}</div>
  <div class="reasons">${data.verdictReasons.map((r) => escapeHtml(r)).join('<br>')}</div>
  <div class="sec-title">${t.findings} · ${data.findings.length}</div>
  ${findingsHtml}
  <div class="sec-title">${t.coverage}</div>
  <div class="meta">${t.pagesTested}: <b>${data.coverage.pagesTested} / ${data.coverage.pagesTotal}</b><br>${t.notCovered}: ${notCovered}</div>
  <div class="note">${t.disclaimer} · Proov · proovqa.com</div>
</div></body></html>`;
}

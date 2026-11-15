// Report renderer — turns a scan's structured result into self-contained HTML reports:
//   developer: everything (verdict, scores, checklist, history, findings with screenshots,
//              steps and fixes, page-by-page results, coverage)
//   owner:     short, business language (verdict, scores, top problems, what it costs you)
// Deterministic (no model). ALL dynamic text from the scanned site is HTML-escaped.

import type { Severity, Verdict } from '@proov/core';
import { toStylesheet } from '@proov/tokens';

export { arabicCaseDetail, arabicDetail, DETAIL_RULES } from './detail-ar.js';
export { arabicCaseName, arabicTitle } from './finding-ar.js';

export interface ReportFinding {
  id?: string;
  ruleId?: string;
  severity: Severity;
  title: string;
  url: string;
  oracle: string;
  category: string;
  fixHint: string;
  type?: 'bug' | 'observation' | 'suggestion' | 'needs-review';
  affectedPages?: number;
  historyStatus?: string;
  customerStatus?: string;
  shotSrc?: string | null;
  /** Arabic title, the detail under it and fix hint (finding-ar.ts / detail-ar.ts / fix-hints.ts), when the rule has them. */
  titleAr?: string;
  detailAr?: string;
  fixHintAr?: string;
  /** A video of the page loading and scrolling, and its Playwright trace (bugs only). */
  videoSrc?: string | null;
  traceSrc?: string | null;
  steps?: string[];
  actual?: string;
  /** Honest counter-argument: why this might not be a bug. */
  whyNotBug?: { en: string; ar: string };
  /** Times Proov reproduced it before reporting, and whether the check is deterministic. */
  reproductions?: number;
  deterministic?: boolean;
  expected?: string;
  /** Lifecycle on this site: first scan that found it, and how many scans found it. */
  firstSeen?: string;
  seenInScans?: number;
  /** The issue opened for it in the site's tracker (GitHub, Jira, Linear), if any. */
  issue?: { tracker: string; key: string; url: string };
}

export interface ReportPage {
  /** page_results id (evidence is fetched separately: it can be large). */
  id?: string;
  hasEvidence?: boolean;
  url: string;
  title: string | null;
  status: string; // pass | issues | blocked | not-tested
  depth: string; // full | light
  httpStatus: number | null;
  findings: number;
  shots: { viewport: string; src: string }[];
  metrics?: Record<string, number> | null;
  notTestedReason?: string | null;
  /** Checks that could not run on this page. */
  checkErrors?: string[] | null;
  /** Responsive result per screen size. */
  screens?: { name: string; width: number; height: number; group: string; label: string; ok: boolean; contentWidth?: number }[] | null;
  /** Tested logged in as this saved test account (absent = as a visitor). */
  role?: string;
  /** Compared with the same page in the previous scan: share of pixels changed per screen size,
   *  with the previous screenshot and a picture marking the change. */
  visual?: {
    previousScanId: string;
    shots: { viewport: string; changedPercent: number; before: string; diff?: string }[];
    /** The page in another engine next to Chrome's picture at the same size. */
    engines?: { engine: string; viewport: string; differentPercent: number; diff?: string }[];
  };
}

export interface ReportChecklistRow {
  key: string;
  label: string;
  blocking: boolean;
  state: string;
  note?: string;
}

export interface ReportData {
  target: string;
  scanDate: string;
  verdict: Verdict;
  verdictReasons: string[];
  findings: ReportFinding[];
  coverage: {
    pagesTested: number;
    pagesTotal: number;
    notCovered: string[];
    /** The checks that ran (passed or failed) of those that apply to the site. */
    checksRun?: { checked: number; of: number };
    pagesFull?: number;
    elementsTested?: number;
    elementsTotal?: number;
    templates?: number;
  };
  scores?: Record<string, number | null>;
  checklist?: ReportChecklistRow[];
  pages?: ReportPage[];
  fixed?: { title: string }[];
  profile?: { primary?: string; profiles?: string[]; platform?: string | null; frameworks?: string[]; locales?: string[] } | null;
  /** Security findings hidden because the domain is not verified (count only). */
  securityHidden?: number;
  /** Coverage gaps the customer can close ("What we need from you"). */
  todos?: { key: string; en: string; ar: string }[];
  /** Extra checks worth running on this kind of site, learned from other scans (step 7b). */
  recommendedChecks?: ReportRecommendedCheck[];
  /** The change this scan tested (its summary, ticket and diff), and how each of its checks went. */
  change?: ReportChange;
  /** The main journeys walked across pages (the money tour, a logged-in app's main area). */
  journeys?: ReportJourneys;
}

export interface ReportRecommendedCheck {
  title: string;
  how: string;
  why: string;
  severity: string;
}

export interface ReportChangeCheck {
  name: string;
  verify: string;
  startUrl: string;
  role?: string;
  outcome: 'passed' | 'failed' | 'not-verified';
  steps: string[];
  reason?: string;
  shotSrc?: string | null;
  /** What the site's owner answered when Proov asked, used in this try. */
  owner?: { ask: string; answer: string }[];
}

export interface ReportChange {
  summary?: string;
  ticket?: { key: string; title: string; url?: string };
  title?: string;
  branch?: string;
  commit?: string;
  files: number;
  pages: string[];
  notes: string[];
  results: ReportChangeCheck[];
}

export interface ReportJourneys {
  results: ReportChangeCheck[];
  notes: string[];
}

export type ReportLang = 'en' | 'ar';
export type ReportMode = 'developer' | 'owner';

export interface RenderOptions {
  mode?: ReportMode;
  theme?: 'dark' | 'light';
}

/** Escape text before it goes into HTML. Prevents stored XSS from scanned-site content. */
export function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Only allow our own asset URLs / data URIs as image sources. */
function safeSrc(src: string | null | undefined): string | null {
  if (!src) return null;
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src)) return src;
  if (/^(\/|https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/)artifacts\//.test(src)) return escapeHtml(src);
  return null;
}

const T = {
  en: {
    verdict: { ready: 'Ready', 'ready-with-risks': 'Ready with risks', 'not-ready': 'Not ready' } as Record<Verdict, string>,
    devTitle: 'Developer report',
    ownerTitle: 'Owner summary',
    scores: 'Scores by area',
    checklist: 'Go-live checklist',
    blocking: 'blocking',
    states: { passed: 'Passed', failed: 'Failed', 'not-testable': 'Not tested', 'not-applicable': 'N/A' } as Record<string, string>,
    history: 'Since the last scan',
    newF: 'new',
    fixedF: 'fixed',
    regressed: 'came back',
    bugs: 'Verified bugs',
    review: 'Needs review',
    notes: 'Observations & suggestions',
    pages: 'Pages tested',
    loggedInAs: 'logged in as',
    coverage: 'Coverage',
    pagesTested: 'Pages tested',
    checksRun: 'Checks run',
    fullTested: 'fully tested in a real browser',
    controls: 'controls clicked',
    notCovered: 'Not covered',
    disclaimer: 'A readiness review against a published checklist — not a guarantee.',
    fix: 'Fix',
    steps: 'Steps',
    seen: 'Seen on',
    pagesWord: 'pages',
    why: 'Why it matters',
    top: 'Top problems to fix',
    checked: 'What we checked',
    noBugs: 'No verified bugs. Nice.',
    hidden: (n: number) => `${n} security issue(s) found — verify domain ownership to see the details.`,
    platform: 'Platform',
    profile: 'Site type',
    notTested: 'not tested',
    whyNot: 'Why this might not be a bug',
    todos: 'What we need from you',
    checksFailed: 'Checks that could not run',
    learned: 'Also worth checking (learned from other scans)',
    change: 'The change tested',
    ticket: 'Ticket',
    branch: 'Branch',
    filesChanged: 'files changed',
    whenItWorks: 'When it works',
    youSaid: 'With your answer',
    outcome: { passed: 'Works', failed: 'Does not work', 'not-verified': 'Not verified' } as Record<string, string>,
    noChecks: 'No checks were run for the change.',
    journeys: 'Main journeys',
    noJourneys: 'No journey could be walked.',
  },
  ar: {
    verdict: { ready: 'جاهز', 'ready-with-risks': 'جاهز مع مخاطر', 'not-ready': 'غير جاهز' } as Record<Verdict, string>,
    devTitle: 'تقرير المطوّر',
    ownerTitle: 'ملخّص صاحب الموقع',
    scores: 'التقييم حسب المجال',
    checklist: 'قائمة جاهزية الإطلاق',
    blocking: 'حرِج',
    states: { passed: 'ناجح', failed: 'فشل', 'not-testable': 'لم يُفحص', 'not-applicable': 'لا ينطبق' } as Record<string, string>,
    history: 'منذ الفحص السابق',
    newF: 'جديد',
    fixedF: 'تم إصلاحه',
    regressed: 'عاد مجدداً',
    bugs: 'أخطاء مؤكدة',
    review: 'بحاجة مراجعة',
    notes: 'ملاحظات واقتراحات',
    pages: 'الصفحات المفحوصة',
    loggedInAs: 'بحساب',
    coverage: 'التغطية',
    pagesTested: 'الصفحات المفحوصة',
    checksRun: 'الفحوص التي أُجريت',
    fullTested: 'فُحصت كاملاً في متصفح حقيقي',
    controls: 'عنصر تم النقر عليه',
    notCovered: 'غير مُغطّى',
    disclaimer: 'مراجعة جاهزية وفق قائمة منشورة — وليست ضماناً.',
    fix: 'الإصلاح',
    steps: 'الخطوات',
    seen: 'ظهر في',
    pagesWord: 'صفحات',
    why: 'لماذا يهم',
    top: 'أهم المشاكل للإصلاح',
    checked: 'ماذا فحصنا',
    noBugs: 'لا توجد أخطاء مؤكدة.',
    hidden: (n: number) => `وُجدت ${n} مشكلة أمنية — أثبت ملكية النطاق لرؤية التفاصيل.`,
    platform: 'المنصة',
    profile: 'نوع الموقع',
    notTested: 'لم يُفحص',
    whyNot: 'لماذا قد لا يكون خطأً',
    todos: 'ما نحتاجه منك',
    checksFailed: 'فحوص لم تكتمل',
    learned: 'يستحق الفحص أيضاً (مما تعلّمناه من فحوص أخرى)',
    change: 'التغيير المُختبَر',
    ticket: 'التذكرة',
    branch: 'الفرع',
    filesChanged: 'ملفات تغيّرت',
    whenItWorks: 'عندما يعمل',
    youSaid: 'بإجابتك',
    outcome: { passed: 'يعمل', failed: 'لا يعمل', 'not-verified': 'لم يُتحقَّق منه' } as Record<string, string>,
    noChecks: 'لم تُشغَّل فحوص للتغيير.',
    journeys: 'الرحلات الرئيسية',
    noJourneys: 'لم يُمكن السير في أي رحلة.',
  },
};

const AREA_AR: Record<string, string> = {
  Functional: 'الوظائف',
  Accessibility: 'إمكانية الوصول',
  Performance: 'الأداء',
  Security: 'الأمان',
  SEO: 'محركات البحث',
  'Mobile & responsive': 'الجوال والتجاوب',
  Content: 'المحتوى',
  'Arabic / RTL': 'العربية / RTL',
};

const IMPACT: Record<string, { en: string; ar: string }> = {
  functional: { en: 'Visitors may be unable to complete what they came for.', ar: 'قد لا يتمكن الزوار من إتمام ما جاؤوا لأجله.' },
  api: { en: 'Data shown or saved may be wrong.', ar: 'قد تكون البيانات المعروضة أو المحفوظة خاطئة.' },
  security: { en: 'Puts customer data and trust at risk.', ar: 'يعرّض بيانات العملاء وثقتهم للخطر.' },
  compromise: { en: 'The site may be hacked — act today.', ar: 'قد يكون الموقع مخترقاً — تصرّف اليوم.' },
  performance: { en: 'Slow pages lose visitors and rank lower on Google.', ar: 'الصفحات البطيئة تخسر الزوار وتتراجع في جوجل.' },
  seo: { en: 'Harder for customers to find you on Google.', ar: 'يصعّب على العملاء إيجادك في جوجل.' },
  accessibility: { en: "Some customers can't use the site; legal risk in some markets.", ar: 'بعض العملاء لا يستطيعون استخدام الموقع؛ ومخاطرة قانونية في بعض الأسواق.' },
  responsive: { en: 'Broken on phones, where most visitors are.', ar: 'معطّل على الجوال حيث أغلب الزوار.' },
  content: { en: 'Looks unfinished and hurts trust.', ar: 'يبدو غير مكتمل ويضرّ بالثقة.' },
  visual: { en: 'Looks broken and hurts trust.', ar: 'يبدو معطّلاً ويضرّ بالثقة.' },
  'rtl-i18n': { en: 'Arabic visitors see a broken layout or reversed text.', ar: 'الزوار العرب يرون تخطيطاً معطّلاً أو نصاً معكوساً.' },
  privacy: { en: "Visitors are tracked without the choice the site promises; legal risk.", ar: 'يُتتبَّع الزوار دون الخيار الذي يعد به الموقع؛ ومخاطرة قانونية.' },
};

const verdictVar: Record<Verdict, string> = {
  ready: 'var(--verdict-ready)',
  'ready-with-risks': 'var(--verdict-risks)',
  'not-ready': 'var(--verdict-not-ready)',
};

const scoreColor = (n: number | null) =>
  n === null ? 'var(--text-faint)' : n >= 85 ? 'var(--verdict-ready)' : n >= 60 ? 'var(--verdict-risks)' : 'var(--verdict-not-ready)';

const CSS = `
*{box-sizing:border-box}
body{background:var(--bg);color:var(--text);margin:0;line-height:1.55;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.wrap{max-width:900px;margin:0 auto;padding:28px 22px 60px}
.top{display:flex;align-items:center;gap:10px;font-weight:600}
.logo{width:26px;height:26px;border-radius:7px;background:var(--text);color:var(--bg);display:grid;place-items:center;font-weight:700;font-size:14px}
.doc{color:var(--text-muted);font-size:13px;margin-inline-start:auto}
h1{font-size:26px;margin:22px 0 4px;letter-spacing:-.02em;word-break:break-all}
.meta{color:var(--text-muted);font-size:13px}
.verdict{display:inline-flex;align-items:center;gap:9px;font-weight:700;font-size:20px;padding:9px 16px;border-radius:12px;margin-top:18px;border:1px solid}
.reasons{color:var(--text-muted);font-size:14px;margin-top:10px}
.sec{font-size:12px;text-transform:uppercase;letter-spacing:.1em;color:var(--text-faint);margin:34px 0 12px;border-bottom:1px solid var(--border);padding-bottom:8px}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.tile{border:1px solid var(--border);border-radius:12px;padding:12px;background:var(--surface)}
.tile .l{font-size:12px;color:var(--text-muted)}.tile .v{font-size:24px;font-weight:700;margin-top:2px}
.bar{height:4px;border-radius:3px;background:var(--border);margin-top:8px;overflow:hidden}.bar i{display:block;height:100%}
table{width:100%;border-collapse:collapse;font-size:13.5px}
td,th{padding:8px 6px;border-bottom:1px solid var(--border);text-align:start;vertical-align:top}
th{color:var(--text-faint);font-weight:500;font-size:12px}
.st{font-weight:600}.st.passed{color:var(--verdict-ready)}.st.failed{color:var(--verdict-not-ready)}.st.not-testable{color:var(--verdict-risks)}.st.not-applicable{color:var(--text-faint)}
.tag{font-size:11px;border:1px solid var(--border);border-radius:999px;padding:1px 8px;color:var(--text-muted);margin-inline-start:6px;white-space:nowrap}
.f{border:1px solid var(--border);border-radius:12px;padding:14px;margin-bottom:10px;background:var(--surface);break-inside:avoid}
.fh{display:flex;gap:10px;align-items:flex-start}
.sev{font-weight:700;font-size:11px;color:#fff;border-radius:6px;padding:3px 8px;flex:none}
.s1{background:var(--severity-s1)}.s2{background:var(--severity-s2)}.s3{background:var(--severity-s3);color:#1b1b1b}.s4{background:var(--severity-s4)}
.ft{font-weight:600}.fm{color:var(--text-muted);font-size:12.5px;margin-top:3px;word-break:break-all}
.fx{font-size:13px;margin-top:8px}.fx b{color:var(--text-muted);font-weight:600}
.steps{font-size:12.5px;color:var(--text-muted);margin:8px 0 0;padding-inline-start:18px}
.shot{margin-top:10px;max-width:100%;max-height:260px;border-radius:8px;border:1px solid var(--border)}
.hist{font-size:11px;font-weight:600;border-radius:999px;padding:1px 8px;margin-inline-start:6px}
.hist.new{color:#7aa2ff;border:1px solid #7aa2ff}.hist.regressed{color:var(--verdict-not-ready);border:1px solid var(--verdict-not-ready)}
.pg{display:grid;grid-template-columns:110px 1fr;gap:12px;border-bottom:1px solid var(--border);padding:10px 0;break-inside:avoid}
.pg img{width:110px;border-radius:6px;border:1px solid var(--border)}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-inline-end:6px}
.dot.pass{background:var(--verdict-ready)}.dot.issues{background:var(--verdict-not-ready)}.dot.not-tested,.dot.blocked{background:var(--text-faint)}
.note{color:var(--text-faint);font-size:12px;margin-top:34px;border-top:1px solid var(--border);padding-top:12px}
.why{font-size:12.5px;color:var(--text-faint);margin-top:6px}.why b{font-weight:600}
ul.todo{margin:0;padding-inline-start:18px;font-size:13.5px}ul.todo li{margin-bottom:6px}
.warn{border:1px solid var(--verdict-risks);color:var(--verdict-risks);border-radius:10px;padding:10px 12px;font-size:13px;margin-top:14px}
ul.nc{margin:0;padding-inline-start:18px;color:var(--text-muted);font-size:13px}
@media print{.f,.pg{break-inside:avoid}.wrap{padding:0}}
`;

function scoreTiles(scores: Record<string, number | null>, lang: ReportLang): string {
  return `<div class="tiles">${Object.entries(scores)
    .map(([area, v]) => {
      const name = lang === 'ar' ? (AREA_AR[area] ?? area) : area;
      return `<div class="tile"><div class="l">${escapeHtml(name)}</div><div class="v" style="color:${scoreColor(v)}">${
        v === null ? '—' : v
      }</div><div class="bar"><i style="width:${v ?? 0}%;background:${scoreColor(v)}"></i></div></div>`;
    })
    .join('')}</div>`;
}

function findingCard(f: ReportFinding, lang: ReportLang, withDetail: boolean): string {
  const t = T[lang];
  const hist =
    f.historyStatus === 'new' ? `<span class="hist new">${t.newF}</span>` : f.historyStatus === 'regressed' ? `<span class="hist regressed">${t.regressed}</span>` : '';
  const pages = f.affectedPages && f.affectedPages > 1 ? `<span class="tag">${t.seen} ${f.affectedPages} ${t.pagesWord}</span>` : '';
  const steps = withDetail && f.steps?.length ? `<ol class="steps">${f.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>` : '';
  const src = safeSrc(f.shotSrc);
  const img = src ? `<img class="shot" src="${src}" alt="">` : '';
  const why = withDetail && f.whyNotBug ? `<div class="why"><b>${t.whyNot}:</b> ${escapeHtml(f.whyNotBug[lang])}</div>` : '';
  return `<div class="f"><div class="fh"><span class="sev s${escapeHtml(f.severity[1] ?? '4')}">${escapeHtml(f.severity)}</span><div style="flex:1;min-width:0">
    <div class="ft">${escapeHtml(titleIn(f, lang))}${hist}${pages}</div>
    <div class="fm">${escapeHtml(f.url)} · ${escapeHtml(f.category)} · oracle: ${escapeHtml(f.oracle)}</div>
    <div class="fx"><b>${t.fix}:</b> ${escapeHtml(fixIn(f, lang))}</div>${why}${steps}${img}</div></div></div>`;
}

const OUTCOME_COLOR: Record<string, string> = { passed: 'var(--ok, #16a34a)', failed: 'var(--bad, #dc2626)', 'not-verified': 'var(--muted, #6b7280)' };

/** The change a scan tested: what it was (ticket, branch, summary), then each check and how it went. */
function changeHtml(c: ReportChange, lang: ReportLang): string {
  const t = T[lang];
  const ticketUrl = c.ticket?.url && /^https?:\/\//i.test(c.ticket.url) ? escapeHtml(c.ticket.url) : null;
  const ticket = c.ticket
    ? `<div class="meta"><b>${t.ticket}:</b> ${ticketUrl ? `<a href="${ticketUrl}" rel="noopener noreferrer">${escapeHtml(c.ticket.key)}</a>` : escapeHtml(c.ticket.key)} — ${escapeHtml(c.ticket.title)}</div>`
    : '';
  const where = [c.title ? escapeHtml(c.title) : '', c.branch ? `${t.branch}: ${escapeHtml(c.branch)}` : '', c.files ? `${c.files} ${t.filesChanged}` : ''].filter(Boolean).join(' · ');
  return `<div class="sec">${t.change}</div>${ticket}${where ? `<div class="meta">${where}</div>` : ''}${c.summary ? `<div class="reasons">${escapeHtml(c.summary)}</div>` : ''}${checksHtml(c.results, c.notes, t.noChecks, lang)}`;
}

/** The main journeys walked across pages, each with how it went. */
function journeysHtml(j: ReportJourneys, lang: ReportLang): string {
  return `<div class="sec">${T[lang].journeys}</div>${checksHtml(j.results, j.notes, T[lang].noJourneys, lang)}`;
}

/** Checks a scan walked in the browser (a change's or a journey): outcome, proof, reason, steps, picture. */
function checksHtml(results: ReportChangeCheck[], notes: string[], none: string, lang: ReportLang): string {
  const t = T[lang];
  const checks = results.length
    ? results
        .map((r) => {
          const src = safeSrc(r.shotSrc);
          const steps = r.steps.length ? `<ol class="steps">${r.steps.map((s) => `<li>${escapeHtml(s.replace(/^\d+\.\s*/, ''))}</li>`).join('')}</ol>` : '';
          return `<div class="f"><div class="fh"><span class="tag" style="color:${OUTCOME_COLOR[r.outcome]};border-color:${OUTCOME_COLOR[r.outcome]}">${escapeHtml(t.outcome[r.outcome] ?? r.outcome)}</span><div style="flex:1;min-width:0">
    <div class="ft">${escapeHtml(r.name)}</div>
    <div class="fm">${escapeHtml(r.startUrl)}${r.role ? ` · ${escapeHtml(r.role)}` : ''}</div>
    <div class="fx"><b>${t.whenItWorks}:</b> ${escapeHtml(r.verify)}</div>${(r.owner ?? []).map((a) => `<div class="fx"><b>${t.youSaid}:</b> ${escapeHtml(a.ask)} → ${escapeHtml(a.answer)}</div>`).join('')}${r.reason ? `<div class="why">${escapeHtml(r.reason)}</div>` : ''}${steps}${src ? `<img class="shot" src="${src}" alt="">` : ''}</div></div></div>`;
        })
        .join('')
    : `<div class="meta">${none}</div>`;
  return `${checks}${notes.length ? `<ul class="nc">${notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>` : ''}`;
}

/** A finding's title and fix hint in the report's language (English when no Arabic exists). */
const titleIn = (f: ReportFinding, lang: ReportLang) => (lang === 'ar' ? (f.titleAr ?? f.title) : f.title);
const fixIn = (f: ReportFinding, lang: ReportLang) => (lang === 'ar' ? (f.fixHintAr ?? f.fixHint) : f.fixHint);

export function renderReportHtml(data: ReportData, lang: ReportLang = 'en', opts: RenderOptions = {}): string {
  const t = T[lang];
  const mode = opts.mode ?? 'developer';
  const theme = opts.theme ?? 'dark';
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const fam = lang === 'ar' ? 'var(--font-arabic)' : 'var(--font-sans)';
  const vColor = verdictVar[data.verdict];
  const bugs = data.findings.filter((f) => (f.type ?? 'bug') === 'bug');
  const review = data.findings.filter((f) => f.type === 'needs-review');
  const notes = data.findings.filter((f) => f.type === 'observation' || f.type === 'suggestion');
  const newCount = data.findings.filter((f) => f.historyStatus === 'new' && (f.type ?? 'bug') === 'bug').length;
  const regressed = data.findings.filter((f) => f.historyStatus === 'regressed').length;

  const head = `<!doctype html><html lang="${lang}" dir="${dir}" data-theme="${theme}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Proov — ${escapeHtml(data.target)}</title>
<style>${toStylesheet()}
body{font-family:${fam}}${CSS}</style></head><body><div class="wrap">
<div class="top"><span class="logo">P</span> Proov <span class="doc">${mode === 'owner' ? t.ownerTitle : t.devTitle}</span></div>
<h1>${escapeHtml(data.target)}</h1>
<div class="meta">${escapeHtml(data.scanDate)}${data.profile?.platform ? ` · ${t.platform}: ${escapeHtml(data.profile.platform)}` : ''}${
    data.profile?.profiles?.length ? ` · ${t.profile}: ${escapeHtml(data.profile.profiles.join(' + '))}` : ''
  }</div>
<div class="verdict" style="color:${vColor};border-color:${vColor}">● ${t.verdict[data.verdict]}</div>
<div class="reasons">${data.verdictReasons.map((r) => escapeHtml(r)).join('<br>')}</div>
${data.change ? changeHtml(data.change, lang) : ''}${data.journeys ? journeysHtml(data.journeys, lang) : ''}${data.securityHidden ? `<div class="warn">${escapeHtml(t.hidden(data.securityHidden))}</div>` : ''}${
    data.todos?.length ? `<div class="sec">${t.todos}</div><ul class="todo">${data.todos.map((x) => `<li>${escapeHtml(x[lang])}</li>`).join('')}</ul>` : ''
  }`;

  const scores = data.scores ? `<div class="sec">${t.scores}</div>${scoreTiles(data.scores, lang)}` : '';
  const cov = data.coverage;
  const coverageHtml = `<div class="sec">${t.coverage}</div>
<div class="meta">${t.pagesTested}: <b>${cov.pagesTested} / ${cov.pagesTotal}</b>${cov.checksRun ? ` · ${t.checksRun}: <b>${cov.checksRun.checked} / ${cov.checksRun.of}</b>` : ''}${cov.pagesFull !== undefined ? ` · ${cov.pagesFull} ${t.fullTested}` : ''}${
    cov.elementsTested ? ` · ${cov.elementsTested}/${cov.elementsTotal} ${t.controls}` : ''
  }</div>
${cov.notCovered.length ? `<div class="meta" style="margin-top:8px"><b>${t.notCovered}:</b></div><ul class="nc">${cov.notCovered.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul>` : ''}`;

  const rec = data.recommendedChecks ?? [];
  const learnedHtml = rec.length
    ? `<div class="sec">${t.learned}</div><ul class="nc">${rec
        .map((c) => `<li><b>${escapeHtml(c.title)}</b> — ${escapeHtml(c.how)}${c.why ? `<br><span class="meta">${escapeHtml(c.why)}</span>` : ''}</li>`)
        .join('')}</ul>`
    : '';

  const foot = `<div class="note">${t.disclaimer} · Proov · proovqa.com</div></div></body></html>`;

  if (mode === 'owner') {
    const top = bugs.slice(0, 5);
    const topHtml = top.length
      ? top
          .map(
            (f) => `<div class="f"><div class="fh"><span class="sev s${escapeHtml(f.severity[1] ?? '4')}">${escapeHtml(f.severity)}</span><div>
<div class="ft">${escapeHtml(titleIn(f, lang))}</div>
<div class="fm"><b>${t.why}:</b> ${escapeHtml((IMPACT[f.category] ?? IMPACT['functional']!)[lang])}</div>
<div class="fx"><b>${t.fix}:</b> ${escapeHtml(fixIn(f, lang))}</div></div></div></div>`,
          )
          .join('')
      : `<div class="meta">${t.noBugs}</div>`;
    return `${head}${scores}<div class="sec">${t.top}</div>${topHtml}${coverageHtml}${learnedHtml}${foot}`;
  }

  const checklist = data.checklist?.length
    ? `<div class="sec">${t.checklist}</div><table><tbody>${data.checklist
        .map(
          (c) =>
            `<tr><td>${escapeHtml(c.label)}${c.blocking ? `<span class="tag">${t.blocking}</span>` : ''}${
              c.note ? `<div class="fm">${escapeHtml(c.note)}</div>` : ''
            }</td><td class="st ${escapeHtml(c.state)}" style="white-space:nowrap">${escapeHtml(t.states[c.state] ?? c.state)}</td></tr>`,
        )
        .join('')}</tbody></table>`
    : '';

  const history =
    newCount || regressed || data.fixed?.length
      ? `<div class="sec">${t.history}</div><div class="meta">${newCount} ${t.newF} · ${regressed} ${t.regressed} · ${data.fixed?.length ?? 0} ${t.fixedF}</div>${
          data.fixed?.length ? `<ul class="nc">${data.fixed.slice(0, 15).map((f) => `<li>✓ ${escapeHtml(f.title)}</li>`).join('')}</ul>` : ''
        }`
      : '';

  const list = (title: string, items: ReportFinding[], detail: boolean) =>
    items.length ? `<div class="sec">${title} · ${items.length}</div>${items.map((f) => findingCard(f, lang, detail)).join('')}` : '';

  const pagesHtml = data.pages?.length
    ? `<div class="sec">${t.pages} · ${data.pages.length}</div>${data.pages
        .map((p) => {
          const shot = p.shots.find((s) => s.viewport === 'mobile') ?? p.shots[0];
          const src = safeSrc(shot?.src);
          const m = p.metrics;
          const perf = m && m['lcp'] ? ` · LCP ${(m['lcp'] / 1000).toFixed(1)}s · CLS ${m['cls']}` : '';
          return `<div class="pg">${src ? `<img src="${src}" alt="">` : '<div></div>'}<div>
<div><span class="dot ${escapeHtml(p.status)}"></span><b>${escapeHtml(p.title || p.url)}</b><span class="tag">${escapeHtml(p.depth)}</span>${p.role ? `<span class="tag">${t.loggedInAs} ${escapeHtml(p.role)}</span>` : ''}</div>
<div class="fm">${escapeHtml(p.url)} · HTTP ${p.httpStatus ?? '—'} · ${p.findings} finding(s)${perf}</div>
${p.notTestedReason ? `<div class="fm">${escapeHtml(p.notTestedReason)}</div>` : ''}${
            p.checkErrors?.length ? `<div class="fm">${t.checksFailed}: ${escapeHtml(p.checkErrors.join(' · '))}</div>` : ''
          }</div></div>`;
        })
        .join('')}`
    : '';

  return `${head}${scores}${checklist}${history}${
    bugs.length ? list(t.bugs, bugs, true) : `<div class="sec">${t.bugs}</div><div class="meta">${t.noBugs}</div>`
  }${list(t.review, review, true)}${list(t.notes, notes, false)}${pagesHtml}${coverageHtml}${learnedHtml}${foot}`;
}

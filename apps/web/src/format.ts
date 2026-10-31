// Small display helpers (pure, unit-tested).

import { currentLang, tr } from './i18n.js';

/** Arabic count + noun: 2–10 take the plural ("5 صفحات"), other counts the singular ("1 صفحة", "38 صفحة"). */
const arCount = (n: number, one: string, many: string): string => `${n} ${n % 100 >= 2 && n % 100 <= 10 ? many : one}`;

export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 45) return tr('just now', 'الآن');
  if (s < 3600) return tr(`${Math.round(s / 60)}m ago`, `منذ ${arCount(Math.round(s / 60), 'دقيقة', 'دقائق')}`);
  if (s < 86400) return tr(`${Math.round(s / 3600)}h ago`, `منذ ${arCount(Math.round(s / 3600), 'ساعة', 'ساعات')}`);
  if (s < 86400 * 7) return tr(`${Math.round(s / 86400)}d ago`, `منذ ${arCount(Math.round(s / 86400), 'يوم', 'أيام')}`);
  // Arabic dates keep Latin digits, like every other number on the dashboard.
  return new Date(iso).toLocaleDateString(currentLang() === 'ar' ? 'ar-u-nu-latn' : undefined);
}

export function duration(fromIso: string | null | undefined, toIso: string | null | undefined, now = Date.now()): string {
  if (!fromIso) return '—';
  const sec = Math.max(0, Math.round(((toIso ? new Date(toIso).getTime() : now) - new Date(fromIso).getTime()) / 1000));
  if (sec < 60) return tr(`${sec}s`, `${sec} ث`);
  const m = Math.floor(sec / 60);
  return m < 60 ? tr(`${m}m ${String(sec % 60).padStart(2, '0')}s`, `${m} د ${String(sec % 60).padStart(2, '0')} ث`) : tr(`${Math.floor(m / 60)}h ${m % 60}m`, `${Math.floor(m / 60)} س ${m % 60} د`);
}

/** "https://www.shop.com/a/b?x" → "shop.com/a/b" (for dense lists). */
/** For display only. In Arabic the address is wrapped in Unicode left-to-right isolates, so it
 *  keeps its order inside a right-to-left sentence ("127.0.0.1/contact", not reversed). */
export function shortUrl(url: string): string {
  let short = url;
  try {
    const u = new URL(url);
    const path = u.pathname === '/' ? '' : u.pathname.replace(/\/$/, '');
    short = u.hostname.replace(/^www\./, '') + path;
  } catch {
    // not an address: shown as it is
  }
  return currentLang() === 'ar' ? `\u2066${short}\u2069` : short;
}

/** Arabic text with technical parts in it (code, addresses, field names, quoted page text,
 *  numbers with units): each run without Arabic letters that holds a Latin letter or a digit is
 *  wrapped in a Unicode first-strong isolate, so it keeps its own order inside the right-to-left
 *  sentence ("parseFloat()", not "()parseFloat"). Spaces, sentence punctuation, dashes and a
 *  bracket whose partner is in the Arabic stay outside the isolate. */
export function isolateRuns(text: string): string {
  return text.replace(/[^\u0600-\u06FF\n\u2066-\u2069]+/g, (run) => {
    if (!/[A-Za-z0-9]/.test(run)) return run;
    let [lead, core, trail] = ['', run, ''];
    const count = (c: string) => core.split(c).length - 1;
    for (let before = ''; before !== core; ) {
      before = core;
      const m = /^([\s—–:,;]*)(.*?)([\s.,:;—–-]*)$/s.exec(core)!;
      [lead, core, trail] = [`${lead}${m[1]}`, m[2]!, `${m[3]}${trail}`];
      if (/[([]$/.test(core) || (core.endsWith(')') && count(')') > count('('))) [core, trail] = [core.slice(0, -1), `${core.slice(-1)}${trail}`];
      if (/^[)\]]/.test(core) || (core.startsWith('(') && count('(') > count(')'))) [lead, core] = [`${lead}${core[0]}`, core.slice(1)];
    }
    return core ? `${lead}\u2068${core}\u2069${trail}` : run;
  });
}

/** Text for the dashboard's language: in Arabic, its technical runs isolated (isolateRuns). */
export const arText = (text: string): string => (currentLang() === 'ar' ? isolateRuns(text) : text);

/** A finding's title in the dashboard's language and the direction to show it in. An Arabic
 *  title is right to left: `dir="auto"` would read the first Latin run (an address, a field
 *  name) and turn the whole line left to right. An English title keeps its own direction. */
export function findingTitle(f: { title: string; titleAr?: string }): { text: string; dir: 'rtl' | 'auto' } {
  return currentLang() === 'ar' && f.titleAr ? { text: isolateRuns(f.titleAr), dir: 'rtl' } : { text: f.title, dir: 'auto' };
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

// Label maps: each entry is a getter, so a lookup reads the dashboard's language at that moment.
export const VERDICT_LABEL: Record<string, string> = {
  get ready() { return tr('Ready', 'جاهز'); },
  get 'ready-with-risks'() { return tr('Ready with risks', 'جاهز مع مخاطر'); },
  get 'not-ready'() { return tr('Not ready', 'غير جاهز'); },
  get running() { return tr('Running', 'قيد الفحص'); },
  get queued() { return tr('Queued', 'في الانتظار'); },
  get failed() { return tr('Failed', 'فشل'); },
  get partial() { return tr('Partial', 'جزئي'); },
};

export const CATEGORY_LABEL: Record<string, string> = {
  get functional() { return tr('Functional', 'الوظائف'); },
  get accessibility() { return tr('Accessibility', 'إمكانية الوصول'); },
  get performance() { return tr('Performance', 'الأداء'); },
  get security() { return tr('Security', 'الأمان'); },
  get seo() { return tr('SEO', 'محركات البحث'); },
  get responsive() { return tr('Mobile & responsive', 'الجوال والتجاوب'); },
  get content() { return tr('Content', 'المحتوى'); },
  get visual() { return tr('Visual', 'المظهر'); },
  get 'rtl-i18n'() { return tr('Arabic / RTL', 'العربية / RTL'); },
  get compromise() { return tr('Compromise', 'الاختراق'); },
  get api() { return tr('API', 'API'); },
  get privacy() { return tr('Privacy', 'الخصوصية'); },
};

/** Kinds of site the profiler tells apart (packages/profiler: P1 small, P2 content, P3 shop, P4 app). */
export const SITE_KIND: Record<string, () => string> = {
  P1: () => tr('Small site', 'موقع صغير'),
  P2: () => tr('Content site', 'موقع محتوى'),
  P3: () => tr('Online shop', 'متجر إلكتروني'),
  P4: () => tr('Web app', 'تطبيق ويب'),
};
/** "Shopify · Online shop" — the platform when known, then each kind, in words. */
export const siteKindText = (p: { platform?: string | null; profiles?: string[] } | null | undefined): string =>
  [p?.platform, ...(p?.profiles ?? []).map((k) => SITE_KIND[k]?.() ?? k)].filter(Boolean).join(' · ');

/** Score areas as the server names them (packages/pipeline/src/checklist.ts AREAS). */
export const AREA_LABEL: Record<string, string> = {
  get Functional() {
    return tr('Functional', 'الوظائف');
  },
  get Accessibility() {
    return tr('Accessibility', 'إمكانية الوصول');
  },
  get Performance() {
    return tr('Performance', 'الأداء');
  },
  get Security() {
    return tr('Security', 'الأمان');
  },
  get SEO() {
    return tr('SEO', 'محركات البحث');
  },
  get 'Mobile & responsive'() {
    return tr('Mobile & responsive', 'الجوال والتجاوب');
  },
  get Content() {
    return tr('Content', 'المحتوى');
  },
  get 'Arabic / RTL'() {
    return tr('Arabic / RTL', 'العربية / من اليمين لليسار');
  },
};

export const SEVERITY_LABEL: Record<string, string> = {
  get S1() { return tr('Blocker', 'حرج جداً'); },
  get S2() { return tr('Critical', 'حرج'); },
  get S3() { return tr('Major', 'مهم'); },
  get S4() { return tr('Minor', 'بسيط'); },
};

/** Arabic singular and plural of the nouns callers count, so English-only plural() calls read in Arabic too. */
const AR_NOUN: Record<string, readonly [one: string, many: string]> = {
  page: ['صفحة', 'صفحات'],
  issue: ['مشكلة', 'مشكلات'],
  problem: ['مشكلة', 'مشكلات'],
  bug: ['خطأ', 'أخطاء'],
  'critical bug': ['خطأ حرج', 'أخطاء حرجة'],
  finding: ['نتيجة', 'نتائج'],
  result: ['نتيجة', 'نتائج'],
  check: ['فحص', 'فحوص'],
  'key check': ['فحص أساسي', 'فحوص أساسية'],
  scan: ['فحص', 'فحوص'],
  case: ['حالة', 'حالات'],
  form: ['نموذج', 'نماذج'],
  link: ['رابط', 'روابط'],
  call: ['استدعاء', 'استدعاءات'],
  round: ['جولة', 'جولات'],
  'test record': ['سجل تجريبي', 'سجلات تجريبية'],
};

/**
 * "3 pages". In Arabic: the noun from `ar`, else from AR_NOUN, else the (already Arabic) words passed in,
 * with the Arabic count rule of arCount().
 */
export function plural(n: number, one: string, many?: string, ar?: string | readonly [one: string, many: string]): string {
  if (currentLang() === 'ar') {
    const [sg, pl] = typeof ar === 'string' ? [ar, ar] : (ar ?? AR_NOUN[one] ?? Object.values(AR_NOUN).find(([s]) => s === one) ?? [one, many ?? one]);
    return arCount(n, sg, pl);
  }
  return `${n} ${n === 1 ? one : (many ?? `${one}s`)}`;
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
  const pages =
    input.pagesTotal > input.pagesTested
      ? tr(`${input.pagesTested} of ${input.pagesTotal} pages tested`, `فُحصت ${input.pagesTested} من ${arCount(input.pagesTotal, 'صفحة', 'صفحات')}`)
      : tr(`${input.pagesTested} pages tested`, `فُحصت ${arCount(input.pagesTested, 'صفحة', 'صفحات')}`);
  const s1 = input.openBySeverity['S1'] ?? 0;
  const s2 = input.openBySeverity['S2'] ?? 0;
  if (input.verdict === 'not-ready') {
    const n = s1 + input.failedBlocking;
    return tr(`${plural(n, 'problem')} ${n === 1 ? 'blocks' : 'block'} going live · ${pages}`, `${plural(n, 'problem')} تمنع الإطلاق · ${pages}`);
  }
  if (input.verdict === 'ready-with-risks') {
    const parts = [
      s2 ? tr(`${plural(s2, 'critical bug')} to fix`, `${plural(s2, 'critical bug')} بحاجة إلى إصلاح`) : null,
      input.notTestableBlocking ? tr(`${plural(input.notTestableBlocking, 'key check')} not tested yet`, `${plural(input.notTestableBlocking, 'key check')} بانتظار الاختبار`) : null,
    ].filter(Boolean);
    return `${parts.length ? parts.join(' · ') : tr('Minor risks to review', 'مخاطر بسيطة للمراجعة')} · ${pages}`;
  }
  return tr(`Ready to go live · ${pages}`, `جاهز للإطلاق · ${pages}`);
}

const dateLocale = () => (currentLang() === 'ar' ? 'ar-u-nu-latn' : undefined);

/** A date in the dashboard's language (Latin digits in Arabic, like the rest of the dashboard). */
export function dateText(d: string | number | Date): string {
  return new Date(d).toLocaleDateString(dateLocale());
}

/** A date and time in the dashboard's language. */
export function dateTimeText(d: string | number | Date): string {
  return new Date(d).toLocaleString(dateLocale());
}

/** Proov's step lines (packages/pipeline/src/findings.ts) in Arabic; null for any other line. */
const STEP_AR: [RegExp, (...m: string[]) => string][] = [
  // the visitor settings a finding needs (browser/src/conditions.ts, privacy.ts, resilience.ts)
  [/^Set the device to dark mode \(prefers-color-scheme: dark\)$/, () => 'اضبط الجهاز على الوضع الداكن (prefers-color-scheme: dark)'],
  [/^Turn on "reduce motion" in the device settings \(prefers-reduced-motion: reduce\)$/, () => 'فعّل "تقليل الحركة" في إعدادات الجهاز (prefers-reduced-motion: reduce)'],
  [/^Set the browser language to Arabic \(Saudi Arabia\), ar-SA, and the time zone to Asia\/Riyadh$/, () => 'اضبط لغة المتصفح على العربية (السعودية) ar-SA، والمنطقة الزمنية على Asia/Riyadh'],
  [/^Use a mid-range phone on 4G \(Chrome DevTools: 150 ms latency, 1\.6 Mbps down, 4× CPU slowdown\)$/, () => 'استخدم هاتفاً متوسطاً على شبكة 4G (أدوات المطوّر في Chrome: تأخير 150 ms، وتنزيل 1.6 Mbps، وإبطاء المعالج 4 مرات)'],
  [/^Open the page in a new private window \(no cookies yet\) and click nothing$/, () => 'افتح الصفحة في نافذة خاصة جديدة (دون ملفات تعريف ارتباط) ولا تنقر على أي شيء'],
  [
    /^Block requests to (\S+) \(Chrome DevTools → Network → right-click a request → Block request domain\), as in an outage of that service$/,
    (h) => `احظر الطلبات إلى ${h} (أدوات المطوّر في Chrome ← الشبكة ← انقر بزر الفأرة الأيمن على طلب ← Block request domain)، كما يحدث عند تعطّل تلك الخدمة`,
  ],
  [/^Log in as the "(.+)" test account$/, (r) => `سجّل الدخول بحساب الاختبار "${r}"`],
  [/^Open (\S+) at (\S+) width$/, (u, w) => `افتح ${u} بعرض ${w}`],
  [/^Open (\S+)$/, (u) => `افتح ${u}`],
  [/^Look at: (.+)$/s, (l) => `انظر إلى: ${l}`],
  [/^Inspect the page$/, () => 'افحص الصفحة'],
  [/^(\d+) places: (.+)$/s, (n, l) => `${n} مواضع: ${l}`],
  [/^Same issue on (\d+) pages, e\.g\. (.+)$/s, (n, l) => `المشكلة نفسها في ${n} صفحات، مثل ${l}`],
  [/^Seen only in (.+), not in Chrome$/, (b) => `ظهرت في ${b} فقط، لا في Chrome`],
  [/^Seen in (.+)$/, (b) => `ظهرت في ${b.replace(/ and /g, ' و')}`],
];

/** A finding's step line in the dashboard's language. */
export function stepLine(line: string): string {
  if (currentLang() !== 'ar') return line;
  for (const [re, ar] of STEP_AR) {
    const m = re.exec(line);
    if (m) return ar(...m.slice(1)).replace(/logged in as "([^"]+)"/g, 'بحساب "$1"').replace(/as a visitor/g, 'كزائر');
  }
  return line;
}

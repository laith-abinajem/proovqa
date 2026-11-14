// Arabic finding details — the "What Proov saw" text under the title. Checks write the detail in
// English (a finding stores "title\ndetail"); this table maps each rule's detail shape to Arabic,
// as finding-ar.ts does for titles, carrying addresses, selectors, field names, entered values,
// page text, numbers, versions and error messages over unchanged. A detail that is only data (an
// address, an error message, the matched text) reads the same in both languages. A rule that is
// not listed, or a detail whose shape no longer matches its entry, gives null — the caller then
// shows the English detail, marked as English.

import { counted, seconds } from './finding-ar.js';

type Build = (...groups: string[]) => string;

/** Rules whose detail is only data: an address, a list of addresses, an error message, the text found. */
const AS_IS = new Set([
  'js-uncaught-error',
  'js-third-party-error',
  'net-4xx',
  'net-5xx',
  'sec-mixed-content',
  'content-placeholder',
  'bidi-unisolated-run',
  'seo-structured-data-invalid',
  'compromise-hidden-spam-links',
  'form-script-error',
]);

const WHO = 'a visitor with Arabic \\(Saudi Arabia\\) browser settings in Riyadh time';
const WHO_AR = 'زائر بإعدادات متصفح عربية (السعودية) وبتوقيت الرياض';

const sec = (s: string) => seconds(s.replace(/ s$/, ''));
/** "HTTP 201, HTTP 500, no answer" (forms.ts) and "no answer code" in Arabic; the codes stay. */
const answersAr = (s: string) => s.replace(/\bno answer\b/g, 'بلا إجابة');
const codesAr = (s: string) => (s === 'no answer code' ? 'دون رمز إجابة' : s);
const users = (n: string) => counted(n, 'مستخدمين', 'مستخدم');
const scans = (n: string) => counted(n, 'فحوصات', 'فحص');

/** "مرة واحدة", "مرتين", "5 مرات", "12 مرة". */
function times(n: string): string {
  if (n === '1') return 'مرة واحدة';
  if (n === '2') return 'مرتين';
  return counted(n, 'مرات', 'مرة');
}

/** ` The page said: "…".` — the page's own words stay as they are. */
const SAID = '(?: The page said: "(.*)"\\.)?';
const saidAr = (m: string) => (m ? ` ظهر في الصفحة: "${m}".` : '');

/** Why Proov did not send a form (forms.ts). */
const WHY_NOT_SENT_AR: Record<string, string> = {
  'sending was off': 'كان الإرسال متوقفاً',
  'sending was off — turn on "Submit forms with test data" to check': 'كان الإرسال متوقفاً — فعّل "إرسال النماذج ببيانات اختبار" للتحقق',
  'this kind of form is never sent': 'هذا النوع من النماذج لا يُرسَل أبداً',
  'two wrong entries were already sent for this form': 'سبق إرسال إدخالين خاطئين لهذا النموذج',
};

/** What Proov saw the browser record (privacy.ts): "trackers: A, B; tracking cookies: _ga". */
const trackedAr = (what: string) => what.replace(/^trackers: /, 'أدوات تتبّع: ').replace(/(^|; )tracking cookies: /, (_m, sep: string) => `${sep ? '؛ ' : ''}ملفات تعريف ارتباط للتتبّع: `);

/** The screens of session.ts; device names stay as they are. */
const SCREEN_AR: Record<string, string> = {
  'Small phone': 'هاتف صغير',
  'Phone landscape': 'هاتف بالوضع الأفقي',
  'iPad portrait': 'iPad بالوضع العمودي',
  'iPad landscape': 'iPad بالوضع الأفقي',
  Laptop: 'حاسوب محمول',
  Desktop: 'حاسوب مكتبي',
};

/** What an API error answer gives away (browser/src/api-capture.ts). */
const LEAK_AR: Record<string, string> = {
  'Python traceback': 'تتبّع أخطاء Python (traceback)',
  'JavaScript stack trace': 'تتبّع مكدّس JavaScript (stack trace)',
  'PHP error with file and line': 'خطأ PHP مع اسم الملف ورقم السطر',
  'database error': 'خطأ من قاعدة البيانات',
  'Java / .NET exception': 'استثناء Java / .NET',
  'Rails error': 'خطأ Rails',
  'server file paths': 'مسارات ملفات على الخادم',
};

const SEVERITY_AR: Record<string, string> = { low: 'منخفضة', medium: 'متوسطة', high: 'عالية', critical: 'حرجة' };

const JSON_TYPE_AR: Record<string, string> = {
  object: 'كائن (object)',
  array: 'قائمة (array)',
  string: 'نص (string)',
  number: 'رقم (number)',
  integer: 'عدد صحيح (integer)',
  boolean: 'قيمة منطقية (boolean)',
  null: 'null',
};

/** One structure problem of openapi.ts shapeProblems(), or null. */
function shapeProblemAr(p: string): string | null {
  const nested = /^first item: (.+)$/s.exec(p);
  if (nested) {
    const inner = shapeProblemAr(nested[1]!);
    return inner === null ? null : `العنصر الأول: ${inner}`;
  }
  const type = /^the answer is an? (\w+), documented as an? (\w+)$/.exec(p);
  if (type) return `الإجابة ${JSON_TYPE_AR[type[1]!] ?? type[1]}، والموثّق ${JSON_TYPE_AR[type[2]!] ?? type[2]}`;
  const missing = /^required field(s?) missing: (.+)$/s.exec(p);
  if (missing) return `${missing[1] ? 'حقول إلزامية ناقصة' : 'حقل إلزامي ناقص'}: ${missing[2]}`;
  return null;
}

/** A recorded flow's target (replay/src/flow.ts describeStep): `button "Add"`, `field "Email"`. */
const ROLE_AR: Record<string, string> = {
  button: 'الزر',
  link: 'الرابط',
  textbox: 'الحقل',
  searchbox: 'حقل البحث',
  checkbox: 'مربع الاختيار',
  radio: 'زر الاختيار',
  combobox: 'القائمة',
  menuitem: 'عنصر القائمة',
  tab: 'التبويب',
  option: 'الخيار',
  heading: 'العنوان',
  element: 'العنصر',
  field: 'الحقل',
};
const targetAr = (t: string) => t.replace(/^([a-z]+) (".*")$/s, (m, role: string, name: string) => (ROLE_AR[role] ? `${ROLE_AR[role]} ${name}` : m));

const STEP_AR: Array<[RegExp, Build]> = [
  [/^Open (\S+)$/, (u) => `افتح ${u}`],
  [/^Click (.+)$/s, (t) => `انقر على ${targetAr(t)}`],
  [/^Type "(.*)" into (.+)$/s, (v, t) => `اكتب "${v}" في ${targetAr(t)}`],
  [/^Choose "(.*)" in (.+)$/s, (v, t) => `اختر "${v}" في ${targetAr(t)}`],
  [/^Press (\S+)$/, (k) => `اضغط ${k}`],
  [/^Check the address contains "(.*)"$/s, (c) => `تحقّق من أن العنوان يحتوي "${c}"`],
  [/^Check "(.*)" is shown$/s, (t) => `تحقّق من ظهور "${t}"`],
];

/** Why a replayed step failed (replay/src/replay.ts); a browser's own error message stays as it is. */
const FLOW_PROBLEM_AR: Array<[RegExp, Build]> = [
  [/^The start page did not open: (.*)$/s, (e) => `لم تفتح صفحة البداية: ${e}`],
  [/^Could not find (.+) on the page\.$/s, (t) => `لم يُعثر على ${targetAr(t)} في الصفحة.`],
  [/^"(.*)" is not shown on the page\.$/s, (t) => `"${t}" غير ظاهر في الصفحة.`],
  [/^The address is (\S+), which does not contain "(.*)"\.$/s, (u, c) => `العنوان ${u}، وهو لا يحتوي "${c}".`],
];

function mapFirst(table: Array<[RegExp, Build]>, text: string): string | null {
  for (const [re, ar] of table) {
    const m = re.exec(text);
    if (m) return ar(...m.slice(1).map((g) => g ?? ''));
  }
  return null;
}

function badInputAr(label: string): string {
  if (label === 'a malformed id') return 'مُعرّف غير صحيح';
  if (label === 'an empty body') return 'طلب بلا محتوى';
  if (label === 'broken JSON') return 'JSON معطوب';
  const field = /^"(.+)" (as the wrong type|far too long|not a number)$/s.exec(label);
  if (!field) return label;
  const how: Record<string, string> = { 'as the wrong type': 'بنوع خاطئ', 'far too long': 'طويل جداً', 'not a number': 'ليس رقماً' };
  return `الحقل "${field[1]}" ${how[field[2]!]}`;
}

function flowAr(detail: string): string | null {
  const at = detail.lastIndexOf('\nSteps: ');
  if (at < 0) return null;
  const problem = detail.slice(0, at);
  const steps = detail
    .slice(at + '\nSteps: '.length)
    .split(' · ')
    .map((s) => {
      const m = /^(\d+)\. (.*)$/s.exec(s);
      const step = m ? mapFirst(STEP_AR, m[2]!) : null;
      return m && step !== null ? `${m[1]}. ${step}` : null;
    });
  if (steps.some((s) => s === null)) return null;
  return `${problem ? (mapFirst(FLOW_PROBLEM_AR, problem) ?? problem) : ''}\nالخطوات: ${steps.join(' · ')}`;
}

function overflowAr(detail: string): string | null {
  const lines = detail.split('\n').map((l) => {
    const m = /^(.+) (\d+)×(\d+): page is (\d+)px wide \(widest element: (.+)\)$/s.exec(l);
    return m ? `${SCREEN_AR[m[1]!] ?? m[1]} ${m[2]}×${m[3]}: عرض الصفحة ${m[4]}px (أعرض عنصر: ${m[5]})` : null;
  });
  return lines.some((l) => l === null) ? null : lines.join('\n');
}

/** "iPhone 15 390×844: "A" is drawn over "B" (at 120, 48); …." (browser/src/responsive.ts). */
function overlapAr(detail: string): string | null {
  const m = /^(.+?) (\d+)×(\d+): (.+)\.$/s.exec(detail);
  if (!m) return null;
  const pairs = m[4]!.split('; ').map((p) => {
    const x = /^"(.*)" is drawn over "(.*)" \(at (\d+), (\d+)\)$/s.exec(p);
    return x ? `"${x[1]}" مرسوم فوق "${x[2]}" (عند ${x[3]}، ${x[4]})` : null;
  });
  return pairs.some((p) => p === null) ? null : `${SCREEN_AR[m[1]!] ?? m[1]} ${m[2]}×${m[3]}: ${pairs.join('؛ ')}.`;
}

function libraryAr(name: string, version: string, from: string, n: string, upgrade: string, listed: string, more: string, date: string): string | null {
  const fromAr = from === 'read from the library itself' ? 'قُرئ الإصدار من المكتبة نفسها' : `من ${from.replace(/^from /, '')}`;
  const fixed = /^fixed in (\S+) or later$/.exec(upgrade);
  const latest = /^the latest fixes are in (\S+), and this line is end of life, so move to a supported version$/.exec(upgrade);
  const upgradeAr = fixed
    ? `أُصلحت في ${fixed[1]} وما بعده`
    : latest
      ? `أحدث الإصلاحات في ${latest[1]}، وهذا الإصدار انتهى دعمه، فانتقل إلى إصدار مدعوم`
      : upgrade === 'this line is end of life and gets no fixes, so move to a supported version'
        ? 'هذا الإصدار انتهى دعمه ولا يتلقى إصلاحات، فانتقل إلى إصدار مدعوم'
        : null;
  if (upgradeAr === null) return null;
  // Each advisory: "CVE-… (medium): <the advisory's own summary> <link>" — the summary stays as published.
  const items = listed.split(' · ').map((x) => x.replace(/^(advisory|[^()]*?) \((low|medium|high|critical)\)/, (_m, ids: string, sev: string) => `${ids === 'advisory' ? 'تنبيه' : ids} (${SEVERITY_AR[sev]})`));
  return `تشغّل الصفحة ${name} ${version} (${fromAr})، وتشمل هذا الإصدار ${counted(n, 'تنبيهات أمنية منشورة', 'تنبيه أمني منشور')} — ${upgradeAr}. ${items.join(' · ')}${more ? ` · و${more} غيرها` : ''}. إمكانية استغلال الثغرة تعتمد على طريقة استخدام الموقع للمكتبة؛ والترقية تحسم المسألة. (بيانات تنبيهات Retire.js، ${date}).`;
}

interface Entry {
  rule: string;
  re: RegExp;
  ar: Build;
}

const ENTRIES: Entry[] = [
  // ---- browser/src/conditions.ts: visitor settings ----
  {
    rule: 'a11y-color-contrast-dark',
    re: /^(\d+) element\(s\) pass WCAG contrast in light mode but fail it when the visitor's device is in dark mode: (.*)\. (https:\/\/\S+)$/s,
    ar: (n, sels, url) => `عدد العناصر التي تحقق تباين WCAG في الوضع الفاتح ولا تحققه عندما يكون جهاز الزائر في الوضع الداكن: ${n} — ${sels}. ${url}`,
  },
  {
    rule: 'a11y-motion-ignores-reduce',
    re: /^With "reduce motion" on \(an accessibility setting for people with vestibular disorders\), these keep moving for over 5 s or forever: (.*)\. Wrap them in @media \(prefers-reduced-motion: no-preference\) — WCAG 2\.3\.3, and 2\.2\.2 for anything that moves longer than 5 s\.$/s,
    ar: (els) =>
      `مع تفعيل "تقليل الحركة" (إعداد إتاحة لمن يعانون اضطرابات التوازن)، تستمر هذه العناصر في الحركة أكثر من 5 ثوانٍ أو بلا توقف: ${els}. ضعها داخل @media (prefers-reduced-motion: no-preference) — المعيار WCAG 2.3.3، و2.2.2 لكل ما يتحرك أكثر من 5 ثوانٍ.`,
  },
  {
    rule: 'i18n-page-fails-locale',
    re: new RegExp(
      `^With English settings the page opens; for ${WHO} (.+?)(?:, then (.+?))?\\. Sites that pick a language or country from the browser's Accept-Language header \\("ar-SA,ar"\\) often redirect to a page that is missing\\.$`,
      's',
    ),
    ar: (first, then) => {
      const failed = (f: string) => f.replace(/^the page answered (\d+)$/, 'أجابت الصفحة بالرمز $1');
      return `بالإعدادات الإنجليزية تفتح الصفحة، أما مع ${WHO_AR}: ${failed(first)}${then ? `، ثم ${failed(then)}` : ''}. المواقع التي تختار اللغة أو البلد من ترويسة Accept-Language في المتصفح ("ar-SA,ar") كثيراً ما تحوّل الزائر إلى صفحة غير موجودة.`;
    },
  },
  {
    rule: 'i18n-broken-text-locale',
    re: new RegExp(
      `^"(.+?)" appears (\\d+) time\\(s\\) for ${WHO} and (\\d+) time\\(s\\) with English settings — first in (.+?)\\. A script formats or reads a date or number with the visitor's settings: with "ar-SA", numbers come out in Arabic-Indic digits \\(١٬٢٣٤٫٥\\), which parseFloat\\(\\) reads as NaN, and (?:in some browsers )?dates in the Hijri calendar\\.$`,
      's',
    ),
    ar: (label, n, english, where) =>
      `يظهر "${label}" ${times(n)} لـ${WHO_AR}، ${english === '0' ? 'ولا يظهر' : `و${times(english)}`} بالإعدادات الإنجليزية — أول ظهور في ${where}. أحد السكربتات ينسّق تاريخاً أو رقماً أو يقرؤه بإعدادات الزائر: مع "ar-SA" تُكتب الأرقام بالأرقام الهندية (١٬٢٣٤٫٥) فتقرؤها parseFloat() على أنها NaN، وفي بعض المتصفحات تُكتب التواريخ بالتقويم الهجري.`,
  },
  {
    rule: 'i18n-script-error-locale',
    re: new RegExp(`^On two visits as ${WHO}, and on neither of two with English settings: (.+)\\.$`, 's'),
    ar: (errs) => `في زيارتين بصفة ${WHO_AR}، ولم يحدث في أي من زيارتين بالإعدادات الإنجليزية: ${errs}.`,
  },
  {
    rule: 'i18n-hijri-dates-locale',
    re: new RegExp(
      `^(\\d+) date\\(s\\) show in the Hijri calendar \\(e\\.g\\. (.+?) for 30 Oct 2026\\) for ${WHO}, and not with English settings: (?:the page formats dates in the Hijri calendar for these settings — some browsers do so by default for "ar-SA" \\(Chrome 130 did; Chrome 151 shows Gregorian\\), and a site can ask for it|the page formats dates with the visitor's own settings, and "ar-SA" means Hijri)\\. If that is not what the site means to show, format with a fixed locale and calendar — (.+) gives 30/10/2026\\.$`,
      's',
    ),
    ar: (n, example, call) =>
      `عدد التواريخ الظاهرة بالتقويم الهجري: ${n} (مثل ${example} بدلاً من 30 أكتوبر 2026) لـ${WHO_AR}، ولا تظهر كذلك بالإعدادات الإنجليزية: الصفحة تنسّق التواريخ بالتقويم الهجري لهذه الإعدادات — بعض المتصفحات تفعل ذلك افتراضياً مع "ar-SA" (كروم 130 كان يفعل، وكروم 151 يعرض التقويم الميلادي)، ويمكن للموقع أن يطلبه. إن لم يكن هذا ما يقصد الموقع عرضه، فنسّق بلغة وتقويم ثابتين — ${call} تعطي 30/10/2026.`,
  },
  {
    rule: 'perf-lcp-slow-4g',
    re: /^Largest contentful paint ([\d.]+) s(?: and ([\d.]+) s| \(a second measurement did not finish\)) \(lab, mid-range phone on 4G: 150 ms latency, 1\.6 Mbps down, 4× slower CPU; good ≤ 2\.5 s, poor > 4 s\)\.$/,
    ar: (a, b) => `ظهر المحتوى الرئيسي (LCP) بعد ${seconds(a)}${b ? ` و${seconds(b)}` : ' (لم يكتمل قياس ثانٍ)'} (قياس مختبري، هاتف متوسط على شبكة 4G: تأخير 150 ms، وتنزيل 1.6 Mbps، ومعالج أبطأ 4 مرات؛ الجيد ≤ 2.5 ثانية، والضعيف > 4 ثوانٍ).`,
  },
  // ---- browser/src/perf.ts ----
  { rule: 'perf-lcp-poor', re: /^LCP ([\d.]+) s \(lab; good ≤ 2\.5 s\)$/, ar: (s) => `LCP ${seconds(s)} (قياس مختبري؛ الجيد ≤ 2.5 ثانية)` },
  { rule: 'perf-lcp-needs-improvement', re: /^LCP ([\d.]+) s \(lab; good ≤ 2\.5 s\)$/, ar: (s) => `LCP ${seconds(s)} (قياس مختبري؛ الجيد ≤ 2.5 ثانية)` },
  { rule: 'perf-cls-poor', re: /^CLS ([\d.]+) \(lab; good ≤ 0\.1\)$/, ar: (c) => `CLS ${c} (قياس مختبري؛ الجيد ≤ 0.1)` },
  { rule: 'perf-cls-needs-improvement', re: /^CLS ([\d.]+) \(lab; good ≤ 0\.1\)$/, ar: (c) => `CLS ${c} (قياس مختبري؛ الجيد ≤ 0.1)` },
  { rule: 'perf-ttfb-slow', re: /^TTFB ([\d.]+) s$/, ar: (s) => `TTFB ${seconds(s)}` },
  { rule: 'perf-page-heavy', re: /^([\d.]+) MB transferred$/, ar: (mb) => `نُقل ${mb} MB` },
  { rule: 'perf-many-requests', re: /^(\d+) requests$/, ar: (n) => counted(n, 'طلبات', 'طلب') },
  // ---- browser/src/resilience.ts ----
  {
    rule: 'perf-third-party-render-blocking',
    re: /^In the page head without async or defer: scripts from (.+?)\. While such a host is slow, visitors see a blank page; add async or defer, or load them after the page\.$/s,
    ar: (hosts) => `في رأس الصفحة دون async أو defer: سكربتات من ${hosts}. عندما يبطئ أحد هذه الخوادم يرى الزوار صفحة فارغة؛ أضف async أو defer، أو حمّلها بعد الصفحة.`,
  },
  {
    rule: 'functional-breaks-without-third-party',
    re: /^With requests to (\S+) cut off \(as in an outage of that service\), the page showed (\d+) characters of text and (\d+) controls, against (\d+) and (\d+) normally\. If \1 is not the platform the site runs on, load what the page needs without it, or show a fallback\.$/,
    ar: (host, text, controls, usualText, usualControls) =>
      `عند قطع الطلبات إلى ${host} (كما يحدث عند تعطّل تلك الخدمة) عرضت الصفحة ${counted(text, 'أحرف', 'حرف')} من النص و${counted(controls, 'عناصر تحكم', 'عنصر تحكم')}، مقابل ${usualText} و${usualControls} في العادة. إن لم يكن ${host} المنصة التي يعمل عليها الموقع، فحمّل ما تحتاجه الصفحة دونه، أو اعرض بديلاً.`,
  },
  // ---- browser: responsive.ts, contrast.ts, exercise.ts ----
  { rule: 'responsive-overflow', re: /^(.+)$/s, ar: (d) => overflowAr(d) ?? '' },
  { rule: 'layout-text-overlap', re: /^(.+)$/s, ar: (d) => overlapAr(d) ?? '' },
  {
    rule: 'engine-controls-missing',
    re: /^(\d+) of the (\d+) buttons, links and fields Chrome shows at the same size are not shown in (.+?): (.+)\.$/s,
    ar: (n, all, engine, list) => `${n} من ${all} من الأزرار والروابط والحقول التي يعرضها Chrome بالمقاس نفسه لا تظهر في ${engine}: ${list.replace(/", "/g, '"، "')}.`,
  },
  {
    rule: 'ui-stuck-loading',
    re: /^Still showing (\d+) s after the page started loading: (.+)\.$/s,
    ar: (n, what) => `ما زال ظاهراً بعد ${seconds(n)} من بدء تحميل الصفحة: ${what.replace(/", "/g, '"، "')}.`,
  },
  {
    rule: 'ui-page-wont-scroll',
    re: /^The page is (\d+)px tall in a (\d+)px window, but neither the mouse wheel nor the End key moved it\.$/,
    ar: (h, w) => `طول الصفحة ${h}px في نافذة ارتفاعها ${w}px، لكن لا عجلة الفأرة ولا مفتاح End حرّكاها.`,
  },
  {
    rule: 'ui-back-button-trapped',
    re: /^Opened fresh, the page put (\d+) entr(?:y|ies) of its own in the browser history; pressing Back left the visitor on the same page\.$/,
    ar: (n) => `عند فتحها من جديد، أضافت الصفحة ${n === '1' ? 'إدخالاً واحداً' : counted(n, 'إدخالات', 'إدخالاً')} خاصاً بها إلى سجلّ المتصفح؛ والضغط على "رجوع" أبقى الزائر في الصفحة نفسها.`,
  },
  { rule: 'ui-scroll-jumps-back', re: /^Scrolled down to (\d+)px; a moment later the page was back at the top\.$/, ar: (y) => `مُرّرت الصفحة إلى ${y}px، وبعد لحظة عادت إلى الأعلى.` },
  {
    rule: 'a11y-contrast-non-latin',
    re: /^"(.*)" — text (.+?) on (.+?)\. Standard tools \(axe-core\) skip contrast on text without Latin letters; Proov checks it with the WCAG formula\.$/s,
    ar: (text, fg, bg) => `"${text}" — نص بلون ${fg} على خلفية ${bg}. الأدوات المعتادة (axe-core) لا تفحص التباين في النص الخالي من الحروف اللاتينية؛ ويفحصه Proov بمعادلة WCAG.`,
  },
  {
    rule: 'list-search-misses-row',
    re: /^Searched "(.*)", a word from a row on the page\. Before: (\d+) rows\. After: (?:(\d+) rows, none with "(?:.*)"|no rows)\.$/s,
    ar: (word, before, after) =>
      `بحث Proov عن "${word}"، وهي كلمة من صفّ ظاهر في الصفحة. قبل البحث: ${counted(before, 'صفوف', 'صفاً')}. بعده: ${after ? `${counted(after, 'صفوف', 'صفاً')} ليس في أيٍّ منها "${word}"` : 'لا صفوف'}.`,
  },
  {
    rule: 'list-search-does-nothing',
    re: /^Searched "(.*)", a word from one row\. All (\d+) rows stayed as they were, (\d+) of them without "(?:.*)"\.$/s,
    ar: (word, all, without) => `بحث Proov عن "${word}"، وهي كلمة من صفّ واحد. بقيت الصفوف كلها (${all}) كما هي، ومنها ${without} ليس فيها "${word}".`,
  },
  {
    rule: 'ui-error-after-click',
    re: /^(?:The page showed: "(.*?)"\.)? ?(?:The site's server answered HTTP (\d{3}) for (\S+)\.)?(?: \(A second try could not run: (.*)\.\))?$/s,
    ar: (said, status, url, why) =>
      [said ? `عرضت الصفحة: "${said}".` : '', status ? `أجاب خادم الموقع بالرمز HTTP ${status} على ${url}.` : '', why ? `(تعذّرت المحاولة الثانية: ${why}.)` : ''].filter(Boolean).join(' '),
  },
  {
    rule: 'ui-dead-click',
    re: /^Using it changed nothing on the page and sent nothing\. A person should check whether it is meant to do something here\.$/,
    ar: () => 'لم يغيّر استخدامه شيئاً في الصفحة ولم يُرسل شيئاً. ينبغي أن يتحقق شخص مما إذا كان يُفترض أن يفعل شيئاً هنا.',
  },
  {
    rule: 'ui-dead-click',
    re: /^No DOM change, navigation, network request or focus change after 2 clicks\.( The control has no label, so its purpose is unknown — a person should check it\.)?$/,
    ar: (unlabelled) =>
      `لم يتغيّر شيء بعد نقرتين: لا تغيير في الصفحة (DOM)، ولا انتقال، ولا طلب شبكة، ولا انتقال للتركيز.${unlabelled ? ' وليس لعنصر التحكم اسم، فالغرض منه غير معروف — يجب أن يتحقق منه شخص.' : ''}`,
  },
  // ---- browser/src/libraries.ts ----
  {
    rule: 'sec-vulnerable-library',
    re: /^The page runs (.+?) (\S+) \((read from the library itself|from \S+)\), which (\d+) published advisor(?:y covers|ies cover) — (.+?)\. (.+?)(?: · and (\d+) more)?\. Whether a flaw can be used depends on how the site calls the library; upgrading removes the question\. \(Retire\.js advisory data, ([^)]+)\.\)$/s,
    ar: (name, version, from, n, upgrade, listed, more, date) => libraryAr(name, version, from, n, upgrade, listed, more, date) ?? '',
  },
  // ---- browser/src/privacy.ts ----
  {
    rule: 'privacy-tracking-before-consent',
    re: /^The site asks for cookie consent \((.+?)\), but before any answer it already loads (.+?)\. Load these only after the visitor accepts \(or use your consent platform's blocking \/ Google consent mode\)\.$/s,
    ar: (banner, what) =>
      `يطلب الموقع الموافقة على ملفات تعريف الارتباط (${banner === 'cookie notice' ? 'إشعار ملفات تعريف الارتباط' : banner})، لكنه قبل أي إجابة يحمّل بالفعل ${trackedAr(what)}. لا تحمّلها إلا بعد موافقة الزائر (أو استخدم الحظر في منصة الموافقة لديك / وضع الموافقة من Google).`,
  },
  {
    rule: 'privacy-tracking-without-consent',
    re: /^On the first visit, with nothing clicked, the site loads (.+?), and shows no cookie banner\. Many privacy laws \(the EU's among them\) require consent first — check what your market's law asks\.$/s,
    ar: (what) =>
      `في الزيارة الأولى ودون النقر على أي شيء، يحمّل الموقع ${trackedAr(what)}، ولا يعرض أي شريط لملفات تعريف الارتباط. كثير من قوانين الخصوصية (ومنها قانون الاتحاد الأوروبي) تشترط الموافقة أولاً — تحقّق مما يطلبه القانون في سوقك.`,
  },
  {
    rule: 'privacy-policy-link-missing',
    re: /^No link to a privacy policy was found on the home page(?:, though it loads (.+?))?\. Visitors \(and app stores, payment providers and ad platforms\) expect one, usually in the footer\.$/s,
    ar: (what) =>
      `لم يُعثر على رابط لسياسة الخصوصية في الصفحة الرئيسية${what ? `، مع أنها تحمّل ${trackedAr(what)}` : ''}. يتوقع الزوار (ومتاجر التطبيقات ومزوّدو الدفع ومنصات الإعلان) وجوده، وعادةً في تذييل الصفحة.`,
  },
  // ---- detectors ----
  {
    rule: 'seo-structured-price-mismatch',
    re: /^Structured data says (.+?), and the page shows no such price\. Search results and AI assistants may quote a wrong price; update the structured data with the price\.$/s,
    ar: (prices) => `البيانات المنظَّمة تذكر ${prices}، والصفحة لا تعرض سعراً كهذا. قد تعرض نتائج البحث والمساعدات الذكية سعراً خاطئاً؛ حدّث البيانات المنظَّمة بالسعر الظاهر.`,
  },
  { rule: 'compromise-cryptominer', re: /^(.+)$/s, ar: (src) => (src === 'inline script' ? 'سكربت مضمَّن في الصفحة' : src) },
  // ---- pipeline/src/site-checks.ts ----
  {
    rule: 'seo-ai-crawlers-blocked',
    re: /^Blocked entirely: (.+?)\. AI assistants and AI search that rely on them cannot read — or cite — your pages\. Fine if intended; otherwise remove these groups or narrow their Disallow rules\.$/s,
    ar: (bots) =>
      `محظورة كلياً: ${bots}. المساعدات الذكية ومحركات البحث بالذكاء الاصطناعي التي تعتمد عليها لا تستطيع قراءة صفحاتك — ولا الاستشهاد بها. لا بأس إن كان ذلك مقصوداً؛ وإلا فاحذف هذه المجموعات أو ضيّق قواعد Disallow فيها.`,
  },
  { rule: 'link-broken-internal', re: /^Linked from:\n(.*)$/s, ar: (pages) => `الصفحات التي فيها الرابط:\n${pages}` },
  { rule: 'link-broken-internal', re: /^Found in sitemap$/, ar: () => 'ورد في خريطة الموقع (sitemap)' },
  { rule: 'link-broken-external', re: /^Linked from:\n(.*)$/s, ar: (pages) => `الصفحات التي فيها الرابط:\n${pages}` },
  // ---- pipeline/src/scan.ts: other engines, recorded flows ----
  { rule: 'browser-page-fails', re: /^It loads in Chrome, but in (.+?) it failed twice: (.*)$/s, ar: (engine, err) => `تفتح في Chrome، لكنها فشلت مرتين في ${engine}: ${err}` },
  { rule: 'flow-failed', re: /^(.*)$/s, ar: (d) => flowAr(d) ?? '' },
  { rule: 'change-check-failed', re: /^(.*)$/s, ar: (d) => flowAr(d) ?? '' },
  { rule: 'form-saved-field-lost', re: /^Typed: "(.*)"\. The form at (the new entry's address|the form's page) (\S+) shows the rest of the entry, without it\.$/s, ar: (typed, place, url) => `ما كُتب: "${typed}". يعرض النموذج في ${place.startsWith('the new') ? 'عنوان الإدخال الجديد' : 'صفحة النموذج'} ${url} بقية الإدخال دونه.` },
  { rule: 'api-other-account-data', re: /^Signed in as (.+?), its answer holds "(.+?)", another test account\. If this account may see it, mark this as not a bug\.\nRequest: (.*)$/s, ar: (role, name, curl) => `باسم ${role}، يتضمّن رده "${name}"، وهو حساب اختبار آخر. إن كان يُسمح لهذا الحساب برؤيته، فعلّم هذا بأنه ليس خطأ.\nالطلب: ${curl}` },
  { rule: 'value-differs-across-pages', re: /^(.+): (.+?) on (\S+), (.+?) on (\S+)\.$/s, ar: (name, a, on, b, there) => `${name}: ${a} في ${on}، و${b} في ${there}.` },
  // ---- pipeline/src/auth-checks.ts ----
  { rule: 'auth-login-refused', re: /^The site refused this test account, which signs in with a saved password\. If its password did not change, the change broke signing in\.$/, ar: () => 'رفض الموقع حساب الاختبار هذا، وهو يسجّل الدخول بكلمة مرور محفوظة. إن لم تتغير كلمة مروره، فالتغيير عطّل تسجيل الدخول.' },
  { rule: 'auth-wrong-password-accepted', re: /^Proov typed a wrong password into the login form once, and the site signed in\.$/, ar: () => 'كتب Proov كلمة مرور خاطئة في نموذج الدخول مرة واحدة، فسجّل الموقع الدخول.' },
  { rule: 'auth-page-open', re: /^As "(.+?)" and with no login at all, this address shows the same page\.$/s, ar: (r) => `باسم "${r}" ودون أي تسجيل دخول، يعرض هذا العنوان الصفحة نفسها.` },
  { rule: 'auth-session-survives', re: /^Proov removed the "(.+?)" account's cookies and stored data from the browser and opened the page again\.$/s, ar: (r) => `أزال Proov ملفات تعريف الحساب "${r}" وبياناته المخزّنة من المتصفح، ثم فتح الصفحة مجدداً.` },
  { rule: 'auth-logout-keeps-session', re: /^After pressing Log out, (.+) still opens for this browser\.$/s, ar: (p) => `بعد الضغط على تسجيل الخروج، ما زالت ${p} تُفتح في هذا المتصفح.` },
  { rule: 'auth-back-after-logout', re: /^The browser shows the page again from its memory: anyone at this computer can read it\. Sending Cache-Control: no-store on signed-in pages stops this\.$/, ar: () => 'يعرض المتصفح الصفحة مجدداً من ذاكرته: يستطيع أي شخص على هذا الجهاز قراءتها. إرسال Cache-Control: no-store في الصفحات التي تتطلب الدخول يمنع ذلك.' },
  { rule: 'auth-role-reach', re: /^No link led "(.+?)" to this page, but its address opens it\. If this account is meant to see it, mark this as not a bug\.$/s, ar: (r) => `لم يقد أي رابط "${r}" إلى هذه الصفحة، لكن عنوانها يفتحها. إن كان يُفترض أن يراها هذا الحساب، فعلّم هذا بأنه ليس خطأ.` },
  // ---- api-testing/src/active.ts ----
  { rule: 'api-check-failed', re: /^It answered (\d+), a server error\.\nRequest: (.*)$/s, ar: (status, curl) => `أجاب بالرمز ${status}، وهو خطأ في الخادم.\nالطلب: ${curl}` },
  { rule: 'api-check-failed', re: /^It answered (\d+), not ([\d or]+)\.\nRequest: (.*)$/s, ar: (status, want, curl) => `أجاب بالرمز ${status}، لا ${want.replace(/ or /g, ' أو ')}.\nالطلب: ${curl}` },
  { rule: 'api-check-failed', re: /^Its answer lacks: (.*)\.\nRequest: (.*)$/s, ar: (fields, curl) => `ينقص رده: ${fields}.\nالطلب: ${curl}` },
  { rule: 'api-check-failed', re: /^Its answer is not JSON, so it lacks: (.*)\.\nRequest: (.*)$/s, ar: (fields, curl) => `رده ليس JSON، فينقصه: ${fields}.\nالطلب: ${curl}` },
  {
    rule: 'api-bad-input-server-error',
    re: /^With (.+?) it answered (\d+)(, twice| and then \d+)\. A wrong request must get a 4xx with a usable message\.\nRequest: (.*)$/s,
    ar: (label, status, how, curl) => `مع ${badInputAr(label)} أجاب بالرمز ${status}${how === ', twice' ? ' مرتين' : `، ثم ${how.replace(' and then ', '')}`}. الطلب الخاطئ يجب أن يتلقى رمز 4xx مع رسالة مفهومة.\nالطلب: ${curl}`,
  },
  { rule: 'api-accepts-bad-input', re: /^With (.+?) it answered (\d+)\. Check whether the server should refuse this\.\nRequest: (.*)$/s, ar: (label, status, curl) => `مع ${badInputAr(label)} أجاب بالرمز ${status}. تحقّق هل ينبغي للخادم رفض هذا.\nالطلب: ${curl}` },
  {
    rule: 'api-open-without-login',
    re: /^Signed in as (.+?) and with no login at all, it answered (\d+) with the same structure\. If this endpoint is meant to be public, mark this as not a bug\.\nRequest: (.*)$/s,
    ar: (role, status, curl) => `مع تسجيل الدخول باسم ${role} ودون أي تسجيل دخول، أجاب بالرمز ${status} بالبنية نفسها. إن كانت نقطة النهاية هذه عامة عن قصد، فعلّم هذا بأنه ليس خطأ.\nالطلب: ${curl}`,
  },
  // ---- pipeline/src/forms.ts (judge) ----
  {
    rule: 'form-server-error',
    re: new RegExp(`^Entered: (.*?)\\. The server answered HTTP (\\d+)\\.${SAID}$`, 's'),
    ar: (entered, status, said) => `المُدخَل: ${entered}. أجاب الخادم بالرمز HTTP ${status}.${saidAr(said)}`,
  },
  {
    rule: 'form-error-not-shown',
    re: /^Entered: (.*?)\. The form did not send, but no field was marked and no message appeared — a person would not know what to fix\.$/s,
    ar: (entered) => `المُدخَل: ${entered}. لم يُرسَل النموذج، لكن لم يُعلَّم أي حقل ولم تظهر أي رسالة — فلن يعرف الشخص ما الذي عليه تصحيحه.`,
  },
  {
    rule: 'form-error-not-shown',
    re: /^Entered: (.*?)\. The server answered HTTP (\d+), and the page shows nothing — the person does not learn why\.$/s,
    ar: (entered, status) => `المُدخَل: ${entered}. أجاب الخادم بالرمز HTTP ${status}، والصفحة لا تعرض شيئاً — فلا يعرف الشخص السبب.`,
  },
  {
    rule: 'form-validation-missing',
    re: /^Entered: (.*?)\. The page sent it without a warning \(Proov stopped the request; (.+?)\)\. The server may still reject it\.$/s,
    ar: (entered, why) => (WHY_NOT_SENT_AR[why] ? `المُدخَل: ${entered}. أرسلته الصفحة دون أي تحذير (أوقف Proov الطلب؛ ${WHY_NOT_SENT_AR[why]}). قد يرفضه الخادم مع ذلك.` : ''),
  },
  {
    rule: 'form-invalid-accepted',
    re: new RegExp(`^Entered: (.*?)\\. The server answered(?: HTTP (\\d+))? with no error — wrong data is saved\\.${SAID}$`, 's'),
    ar: (entered, status, said) => `المُدخَل: ${entered}. أجاب الخادم${status ? ` بالرمز HTTP ${status}` : ''} دون أي خطأ — فحُفظت بيانات خاطئة.${saidAr(said)}`,
  },
  {
    rule: 'form-optional-required',
    re: new RegExp(`^Left empty: (.*?)\\. The form refused to send, but the field has no required mark \\(no \\* or required attribute\\)\\.${SAID}$`, 's'),
    ar: (fields, said) => `تُرك فارغاً: ${fields}. رفض النموذج الإرسال، لكن الحقل لا يحمل علامة الإلزام (لا * ولا السمة required).${saidAr(said)}`,
  },
  // The server's refusal first: the general shape below would also read "HTTP 422." as part of the entry.
  {
    rule: 'form-valid-refused',
    re: new RegExp(`^Entered: (.*?)\\. HTTP (\\d+)\\.${SAID}$`, 's'),
    ar: (entered, status, said) => `المُدخَل: ${entered}. HTTP ${status}.${saidAr(said)}`,
  },
  {
    rule: 'form-valid-refused',
    re: new RegExp(`^Entered: (.*?)\\.(?: Marked as wrong: (.+?)\\.)?${SAID}$`, 's'),
    ar: (entered, wrong, said) => `المُدخَل: ${entered}.${wrong ? ` عُلِّم على أنه خاطئ: ${wrong}.` : ''}${saidAr(said)}`,
  },
  {
    rule: 'form-submit-does-nothing',
    re: /^Entered: (.*?)\. Nothing was sent, no field was marked and no message appeared\.$/s,
    ar: (entered) => `المُدخَل: ${entered}. لم يُرسَل شيء، ولم يُعلَّم أي حقل، ولم تظهر أي رسالة.`,
  },
  {
    rule: 'form-saved-text-changed',
    re: /^Typed: "(.*)"\. Shown by (the new entry's address|the form's page) (\S+): "(.*)"\.$/s,
    ar: (typed, place, url, came) => `ما كُتب: "${typed}". وما عرضه ${place.startsWith('the new') ? 'عنوان الإدخال الجديد' : 'صفحة النموذج'} ${url}: "${came}".`,
  },
  {
    rule: 'form-saved-not-found',
    re: /^The site accepted the entry and named its address, but (the new entry's address|the form's page) (\S+) does not show it \(looked for "(.*)"\)\.$/s,
    ar: (place, url, text) => `قبِل الموقع الإدخال وذكر عنوانه، لكن ${place.startsWith('the new') ? 'عنوان الإدخال الجديد' : 'صفحة النموذج'} ${url} لا يعرضه (بحث Proov عن "${text}").`,
  },
  {
    rule: 'form-no-confirmation',
    re: /^The server accepted the entry, but no message, page change or update tells the person it worked\.$/,
    ar: () => 'قبِل الخادم الإدخال، لكن لا رسالة ولا تغيّر في الصفحة ولا تحديث يُخبر الشخص بأن العملية نجحت.',
  },
  // ---- pipeline/src/forms.ts: several users saving at once, and rate limits ----
  {
    rule: 'conc-write-errors',
    re: /^Alone the form saved \(HTTP (\d+)\)\. Sent by (\d+) sessions at the same moment, it answered (.*?)\. Writes that fail only when they arrive together point to a lock, a deadlock or a shared resource that is not safe under parallel use\.$/s,
    ar: (alone, n, got) =>
      `منفرداً حُفظ النموذج (HTTP ${alone}). وعند إرساله من ${users(n)} في اللحظة نفسها أجاب: ${answersAr(got)}. الكتابة التي تفشل فقط عندما تصل معاً تشير إلى قفل أو حالة جمود أو مورد مشترك غير آمن للاستخدام المتوازي.`,
  },
  {
    rule: 'conc-write-duplicates',
    re: /^Sent twice in a row, the site refused the same entry the second time \(HTTP (\d+)\)\. Sent by (\d+) sessions at the same moment, it saved (\d+) of them \((.*?)\)\. The check for an existing entry and the save are not one step, so entries that arrive together all pass the check — a unique constraint or a transaction closes the gap\.$/s,
    ar: (refused, n, kept, got) =>
      `عند الإرسال مرتين بالتتابع رفض الموقع الإدخال نفسه في المرة الثانية (HTTP ${refused}). وعند إرساله من ${users(n)} في اللحظة نفسها حفظ ${kept} منها (${answersAr(got)}). التحقق من وجود الإدخال والحفظ ليسا خطوة واحدة، فتمرّ من التحقق كل الإدخالات التي تصل معاً — قيد فريد أو معاملة يسدّ هذه الثغرة.`,
  },
  {
    rule: 'form-double-submit',
    re: /^A double click on "(.*?)" sent the form twice, and both were saved \((.*?)\)\.(?: The site refuses the same entry sent twice in a row \(HTTP (\d+)\), so the second save is a duplicate it does not mean to keep\.)? Disable the button while the form is sending, or make saving the same entry twice harmless\.$/s,
    ar: (label, got, refused) =>
      `أرسل النقر المزدوج على "${label}" النموذج مرتين، وحُفظت المرتان (${answersAr(got)}).${
        refused ? ` والموقع يرفض الإدخال نفسه عند إرساله مرتين بالتتابع (HTTP ${refused})، فالحفظ الثاني تكرار لا يقصد الاحتفاظ به.` : ''
      } عطّل الزر أثناء إرسال النموذج، أو اجعل حفظ الإدخال نفسه مرتين بلا أثر.`,
  },
  {
    rule: 'sec-no-login-rate-limit',
    re: /^(\d+) wrong logins with a made-up account in (\d+) s, each from a fresh browser: every one was answered as usual \((.*?); slowest ([\d.]+) s\), with no "too many attempts" message, no CAPTCHA and no slowdown\. Someone guessing passwords is not slowed down — limit attempts per account and per address \(OWASP ASVS 2\.2\.1\)\.$/s,
    ar: (n, secs, codes, slowest) =>
      `${n} محاولة دخول خاطئة بحساب مختلَق خلال ${seconds(secs)}، كلٌّ من متصفح جديد: أُجيبت جميعها كالمعتاد (${codesAr(codes)}؛ الأبطأ ${seconds(slowest)})، دون رسالة "محاولات كثيرة" ودون CAPTCHA ودون إبطاء. من يخمّن كلمات المرور لا يُبطَّأ — حدّد المحاولات لكل حساب ولكل عنوان (OWASP ASVS 2.2.1).`,
  },
  {
    rule: 'sec-no-reset-rate-limit',
    re: /^(\d+) reset requests for one address in (\d+) s, each from a fresh browser: every one was answered as usual \((.*?); slowest ([\d.]+) s\), with no "too many attempts" message, no CAPTCHA and no slowdown\. Anyone can flood an inbox with reset emails — limit requests per address and per sender\.$/s,
    ar: (n, secs, codes, slowest) =>
      `${counted(n, 'طلبات استعادة', 'طلب استعادة')} لعنوان واحد خلال ${seconds(secs)}، كلٌّ من متصفح جديد: أُجيبت جميعها كالمعتاد (${codesAr(codes)}؛ الأبطأ ${seconds(slowest)})، دون رسالة "محاولات كثيرة" ودون CAPTCHA ودون إبطاء. يستطيع أي أحد إغراق صندوق بريد برسائل الاستعادة — حدّد الطلبات لكل عنوان ولكل مرسِل.`,
  },
  // ---- pipeline/src/speed-history.ts ----
  {
    rule: 'perf-slower-than-usual',
    re: /^Largest contentful paint ([\d.]+ s) now; usually ([\d.]+ s) \(median of the last (\d+) scan\(s\), lab\)\. A one-off can be noise — if it shows again, look at what changed on this page\.$/,
    ar: (now, usual, n) => `ظهر المحتوى الرئيسي (LCP) الآن بعد ${sec(now)}، وعادةً بعد ${sec(usual)} (الوسيط في آخر ${scans(n)}، قياس مختبري). قد تكون مرة عابرة — فإن تكررت، فانظر ما الذي تغيّر في هذه الصفحة.`,
  },
  {
    rule: 'perf-heavier-than-usual',
    re: /^The page now downloads ([\d.]+ [KM]B); usually ([\d.]+ [KM]B) \(median of the last (\d+) scan\(s\)\)\. New large images, videos or scripts are the usual cause\.$/,
    ar: (now, usual, n) => `تنزّل الصفحة الآن ${now}، وعادةً ${usual} (الوسيط في آخر ${scans(n)}). السبب المعتاد صور أو فيديوهات أو سكربتات كبيرة جديدة.`,
  },
  // ---- pipeline/src/concurrency.ts ----
  {
    rule: 'conc-login-fails',
    re: /^(\d+) of (\d+) logins made at the same time with the correct password failed; one login alone works\. It may be the site's protection against many logins — if real customers share an account \(a team, a family\), they will hit it\.$/,
    ar: (failed, all) =>
      `فشل ${failed} من أصل ${all} تسجيل دخول تمت في الوقت نفسه بكلمة المرور الصحيحة، بينما ينجح تسجيل الدخول منفرداً. قد تكون هذه حماية الموقع من كثرة تسجيلات الدخول — لكن إن كان عملاء حقيقيون يتشاركون حساباً (فريق أو عائلة) فسيواجهونها.`,
  },
  {
    rule: 'conc-single-session',
    re: /^Logging in a second time ended the first session(?: \(after (\d+) logins at once, (\d+) still worked\))?\. The site keeps one session per account — fine if intended, a surprise for people who use two devices\.$/,
    ar: (all, still) =>
      `تسجيل الدخول مرة ثانية أنهى الجلسة الأولى${all ? ` (بعد ${all} تسجيلات دخول في آن واحد، بقي ${still} منها يعمل)` : ''}. يُبقي الموقع جلسة واحدة لكل حساب — لا بأس إن كان ذلك مقصوداً، لكنه مفاجئ لمن يستخدم جهازين.`,
  },
  {
    rule: 'conc-errors',
    re: /^Alone it answered HTTP (\d+)\. With (\d+) users at the same time, (\d+) of (\d+) requests failed \((.*)\)\.$/s,
    ar: (status, n, failed, all, errors) =>
      `منفرداً أجاب بالرمز HTTP ${status}. ومع ${users(n)} في الوقت نفسه فشل ${failed} من أصل ${all} طلب (${errors.replace(/\btime-out\b/g, 'انتهاء المهلة').replace(/\bno answer\b/g, 'بلا إجابة')}).`,
  },
  {
    rule: 'conc-slow',
    re: /^Alone: ([\d.]+ s)\. With (\d+) users at once: median ([\d.]+ s), slowest 5% over ([\d.]+ s)\.$/,
    ar: (alone, n, median, p95) => `منفرداً: ${sec(alone)}. ومع ${users(n)} في آن واحد: الوسيط ${sec(median)}، وأبطأ 5% أكثر من ${sec(p95)}.`,
  },
  {
    rule: 'conc-sessions-ended',
    re: /^(\d+) request\(s\) of logged-in sessions got the login page or "not allowed" \(401 \/ 403\) instead of the page, on: (.+?)\. It can be the site's session policy \(short sessions, one session per account\) — or sessions lost when several users are active\. Those requests are not counted as failures\.$/s,
    ar: (n, where) =>
      `عدد طلبات الجلسات المسجّلة الدخول التي تلقّت صفحة تسجيل الدخول أو "غير مسموح" (401 / 403) بدلاً من الصفحة: ${n}، في: ${where}. قد تكون هذه سياسة الجلسات في الموقع (جلسات قصيرة، أو جلسة واحدة لكل حساب) — أو جلسات تضيع عندما ينشط عدة مستخدمين. هذه الطلبات لا تُحسب حالات فشل.`,
  },
  {
    rule: 'conc-rate-limited',
    re: /^With (\d+) users at once the site answered "too many requests" on: (.+?)\. Rate limits protect a site; check they do not hit real customers \(an office behind one address, a busy sale\)\.$/s,
    ar: (n, where) => `مع ${users(n)} في آن واحد أجاب الموقع بـ"طلبات كثيرة جداً" في: ${where}. حدود الطلبات تحمي الموقع؛ تأكّد أنها لا تصيب عملاء حقيقيين (مكتب خلف عنوان واحد، أو تخفيضات مزدحمة).`,
  },
  // ---- api-testing/src/index.ts (a curl line may follow; it stays as it is) ----
  {
    rule: 'api-slow',
    re: /^(\d+) of (\d+) call\(s\) took longer than ([\d.]+ s) \(median ([\d.]+ s), slowest ([\d.]+ s)\)\. Pages waiting on it: (.*?)\.$/s,
    ar: (slow, all, limit, median, slowest, pages) => `استغرق ${slow} من أصل ${all} استدعاء أكثر من ${sec(limit)} (الوسيط ${sec(median)}، والأبطأ ${sec(slowest)}). الصفحات التي تنتظره: ${pages}.`,
  },
  {
    rule: 'api-error-details',
    re: /^An error answer \(HTTP (\d+)\) contains a (.+?)\. Internals like these help an attacker map the server; show a plain message and log the details on the server\.$/s,
    ar: (status, leak) => `إجابة خطأ (HTTP ${status}) تحتوي ${LEAK_AR[leak] ?? leak}. تفاصيل داخلية كهذه تساعد المهاجم على رسم خريطة الخادم؛ اعرض رسالة بسيطة وسجّل التفاصيل على الخادم.`,
  },
  {
    rule: 'api-secret-fields',
    re: /^The answer carries (.+?) with a value \(values not recorded\)\. The browser — and anyone who opens the developer tools — receives them; remove them from the answer\.$/s,
    ar: (fields) => `تحمل الإجابة ${fields} بقيمة (لم تُسجَّل القيم). يستلمها المتصفح — وكل من يفتح أدوات المطوّر؛ احذفها من الإجابة.`,
  },
  {
    rule: 'api-credential-in-url',
    re: /^The address carries (.+?) in its query \(value redacted here\)\. Addresses end up in server logs, browser history and proxies; send it in a header or the body\.$/s,
    ar: (params) => `يحمل العنوان ${params} في معاملات الاستعلام (القيمة محجوبة هنا). العناوين تنتهي في سجلات الخادم وسجل المتصفح والوسطاء (proxies)؛ أرسلها في ترويسة أو في جسم الطلب.`,
  },
  {
    rule: 'api-contract-changed',
    re: /^(?:Fields gone: (.+?)(?: and (\d+) more)?\. )?(?:Type changed: (.+?)\. )?If an app or integration reads these fields, it breaks; if the change was intended, mark this as not a bug\.$/s,
    ar: (gone, more, changed) =>
      `${gone ? `حقول اختفت: ${gone}${more ? ` و${more} غيرها` : ''}. ` : ''}${changed ? `حقول تغيّر نوعها: ${changed}. ` : ''}إن كان تطبيق أو تكامل يقرأ هذه الحقول فسيتعطّل؛ وإن كان التغيير مقصوداً فعلِّم هذه الملاحظة بأنها ليست خطأ.`,
  },
  // ---- api-testing/src/openapi.ts ----
  {
    rule: 'api-auth-not-enforced',
    re: /^The site's API description \((\S+)\) says GET (\S+) needs credentials; called with none, it answered (\d+) with (\d+) bytes(?: of JSON \((?:a list of (\d+)|fields: (.*?))\))?\. Values are not shown here\.$/s,
    ar: (spec, path, status, bytes, items, fields) =>
      `وصف واجهة API في الموقع (${spec}) يقول إن GET ${path} يحتاج بيانات اعتماد؛ وعند طلبه دونها أجاب بالرمز ${status} ومعه ${bytes} بايت${items ? ` من JSON (قائمة من ${counted(items, 'عناصر', 'عنصر')})` : fields ? ` من JSON (الحقول: ${fields})` : ''}. القيم لا تُعرض هنا.`,
  },
  {
    rule: 'api-spec-server-error',
    re: /^A documented read \((\S+)\) answered (\d+)(?: and then (\d+))? to a plain GET with no values Proov made up\.$/,
    ar: (spec, first, then) => `قراءة موثّقة (${spec}) أجابت بالرمز ${first}${then ? ` ثم ${then}` : ''} على طلب GET بسيط لم يختلق Proov فيه أي قيمة.`,
  },
  {
    rule: 'api-spec-mismatch',
    re: /^GET (\S+) answered (\d+), and (.+) \((\S+)\)\. Apps built on the description — mobile apps, partners, generated clients — read this answer wrongly\.$/s,
    ar: (path, status, problems, spec) => {
      const ar = problems.split('; ').map(shapeProblemAr);
      return ar.some((p) => p === null)
        ? ''
        : `أجاب GET ${path} بالرمز ${status}، و${ar.join('؛ ')} (${spec}). التطبيقات المبنية على الوصف — تطبيقات الجوال والشركاء والعملاء المولَّدون آلياً — ستقرأ هذه الإجابة خطأً.`;
    },
  },
];

const PHONE_ENTRIES: Entry[] = [];

// ---- phones, by touch (browser/src/phone.ts, pipeline forms.ts and scan.ts) ----

/** `"Home", "Pricing" and 3 more` → `"Home"، "Pricing" و3 غيرها`; the link texts stay. */
const namesAr = (l: string) => l.replace(/", "/g, '"، "').replace(/ and (\d+) more$/, ' و$1 غيرها');
const PHONE_AR = 'على هاتف بعرض 390px';
const KEYBOARD = (px: string) => `${PHONE_AR} ولوحة المفاتيح ظاهرة على الشاشة (${px}px منها)`;

PHONE_ENTRIES.push(
  {
    rule: 'engine-looks-different',
    re: /^At the same screen size, ([\d.]+)% of what is on the page in (.+?) has nothing like it in Chrome's picture \(allowing for text drawn differently and lines that wrap elsewhere\): a section missing, unstyled or laid out another way\. The picture marks it\.$/s,
    ar: (n, e) => `على مقاس الشاشة نفسه، ${n}% مما في الصفحة في ${e} لا يشبهه شيء في صورة Chrome (مع مراعاة اختلاف رسم النص والتفاف الأسطر): قسم مفقود، أو بلا تنسيق، أو مرتّب بطريقة أخرى. الصورة تُبرز ذلك.`,
  },
  {
    rule: 'media-wont-play',
    re: /^The page's (video|sound file) \((.*?)\) uses (\S+): (.*)\.$/s,
    ar: (kind, name, src, why) => {
      const thing = kind === 'video' ? 'الفيديو' : 'الملف الصوتي';
      const meaning: Record<string, string> = {
        'a network error while loading it': 'خطأ في الشبكة أثناء تحميله',
        'the file is damaged (it could not be decoded)': 'الملف تالف (تعذّر فكّ ترميزه)',
        'the address or the format is not supported': 'العنوان أو الصيغة غير مدعومين',
        unknown: 'غير معروف',
      };
      let m = /^the address answers HTTP (\d+)$/.exec(why);
      if (m) return `${thing} في الصفحة (${name}) يستخدم ${src}: يُجيب العنوان بالرمز HTTP ${m[1]}.`;
      m = /^the address answers with a web page \(text\/html, HTTP (\d+)\), not the (?:video|sound file)$/.exec(why);
      if (m) return `${thing} في الصفحة (${name}) يستخدم ${src}: يُجيب العنوان بصفحة ويب (text/html، HTTP ${m[1]}) لا بـ${thing}.`;
      m = /^the browser could not play it — error (\d+): (.*) \(it says it plays (.*)\)$/.exec(why);
      if (m && meaning[m[2]!]) return `${thing} في الصفحة (${name}) يستخدم ${src}: لم يستطع المتصفح تشغيله — الخطأ ${m[1]}: ${meaning[m[2]!]} (مع أنه يقول إنه يشغّل ${m[3]}).`;
      return '';
    },
  },
  {
    rule: 'media-autoplay-not-muted',
    re: /^(.*) has autoplay but is not muted\. Chrome, Safari and Firefox start a video by itself only when it is muted, until the visitor has used the site; add muted \(and playsinline for iPhones\)\.$/s,
    ar: (name) => `${name} مضبوط على autoplay لكن صوته غير مكتوم. لا يبدأ Chrome وSafari وFirefox تشغيل فيديو تلقائياً إلا إن كان مكتوم الصوت، ما لم يكن الزائر قد تفاعل مع الموقع؛ أضف muted (وplaysinline لأجهزة iPhone).`,
  },
  {
    rule: 'media-embed-unavailable',
    re: /^The page embeds the (YouTube|Vimeo) video (\S+) \((\S+)\); (?:YouTube|Vimeo) answers HTTP (\d+) for it: (.*)\. Visitors see "Video unavailable" in its place\.$/s,
    ar: (p, id, src, status, why) => {
      const whyAr: Record<string, string> = {
        'there is no such video (it was deleted, or the address is wrong)': 'لا يوجد فيديو بهذا المعرّف (حُذف، أو العنوان خاطئ)',
        'the video is private, or its owner turned off embedding': 'الفيديو خاص، أو أوقف صاحبه السماح بتضمينه',
        'the video was deleted or made private': 'حُذف الفيديو أو جُعل خاصاً',
      };
      return whyAr[why] ? `تضمّن الصفحة فيديو ${p} ذا المعرّف ${id} (${src})؛ ويُجيب ${p} عنه بالرمز HTTP ${status}: ${whyAr[why]}. يرى الزوار "Video unavailable" مكانه.` : '';
    },
  },
  {
    rule: 'time-shown-in-utc',
    re: /^"(.*)": the page's own data \((.*?)\) says (\S+), which is (\d\d:\d\d) for a visitor in (\S+)(?: and (\d\d:\d\d) where it was stated)?; the page shows (\d\d:\d\d), the UTC time(?: \((\d+) times like this on the page\))?\.$/s,
    ar: (near, where, iso, visitor, tz, stated, shown, n) =>
      `"${near}": بيانات الصفحة نفسها (${where}) تذكر ${iso}، أي ${visitor} لزائر في ${tz}${stated ? ` و${stated} في المكان الذي ذُكر فيه` : ''}؛ والصفحة تعرض ${shown}، وهو توقيت UTC${n ? ` (${counted(n, 'أوقات', 'وقتاً')} مثله في الصفحة)` : ''}.`,
  },
  {
    rule: 'time-shown-in-utc',
    re: /^The page's API \((.*?)\) gives (\S+), which is (\d\d:\d\d) for a visitor in (\S+)(?: and (\d\d:\d\d) where it was stated)?; the page shows (\d\d:\d\d), the UTC time(?: \((\d+) times like this on the page\))?\.$/s,
    ar: (where, iso, visitor, tz, stated, shown, n) =>
      `يُعطي API الصفحة (${where}) القيمة ${iso}، أي ${visitor} لزائر في ${tz}${stated ? ` و${stated} في المكان الذي ذُكرت فيه` : ''}؛ والصفحة تعرض ${shown}، وهو توقيت UTC${n ? ` (${counted(n, 'أوقات', 'وقتاً')} مثله في الصفحة)` : ''}.`,
  },
  {
    rule: 'mobile-nav-missing',
    re: /^On a 390px phone, (\d+) of the (\d+) links in the site's navigation are hidden \((.*)\), and Proov found no menu button at the top of the page that could show them\.$/s,
    ar: (h, t, l) => `${PHONE_AR}، ${h} من ${t} روابط في قائمة الموقع مخفية (${namesAr(l)})، ولم يجد Proov في أعلى الصفحة زرّ قائمة يمكنه إظهارها.`,
  },
  {
    rule: 'mobile-menu-wont-open',
    re: /^On a 390px phone, (\d+) of the (\d+) links in the site's navigation are hidden \((.*)\)\. Tapping (.*) did not show them\.$/s,
    ar: (h, t, l, tried) => `${PHONE_AR}، ${h} من ${t} روابط في قائمة الموقع مخفية (${namesAr(l)}). النقر على ${namesAr(tried)} لم يُظهرها.`,
  },
  {
    rule: 'mobile-menu-covered',
    re: /^On a 390px phone, tapping "(.*)" opens the menu, but the page stays on top of its links \((.*)\): a tap lands on the page, not on the link\.$/s,
    ar: (t, l) => `${PHONE_AR}، النقر على "${t}" يفتح القائمة، لكن الصفحة تبقى فوق روابطها (${namesAr(l)}): النقرة تقع على الصفحة لا على الرابط.`,
  },
  {
    rule: 'mobile-menu-wont-close',
    re: /^On a 390px phone, "(.*)" opens the menu, but neither tapping it again, a close button in the menu, nor the Escape key closes it\.$/s,
    ar: (t) => `${PHONE_AR}، "${t}" يفتح القائمة، لكن لا النقر عليه مرة أخرى ولا زر إغلاق في القائمة ولا مفتاح Escape يُغلقها.`,
  },
  {
    rule: 'mobile-carousel-no-swipe',
    re: /^The slider \((.*)\) shows (\d+) of its (\d+) slides on a 390px phone\. Swiping across it, either way, did nothing; its ("next" arrow moves|dots move) it\.$/s,
    ar: (n, shown, all, by) => `شريط العرض (${n}) يُظهر ${shown} من ${counted(all, 'شرائح', 'شريحة')} ${PHONE_AR}. السحب عليه في الاتجاهين لم يفعل شيئاً؛ ${by === 'dots move' ? 'نقاطه تحرّكه' : 'سهم "التالي" يحرّكه'}.`,
  },
  {
    rule: 'mobile-carousel-stuck',
    re: /^The slider \((.*)\) shows (\d+) of its (\d+) slides on a 390px phone\. Swiping across it, either way, did nothing, and it has no arrow or dot that moves it: the other slides cannot be reached\.$/s,
    ar: (n, shown, all) => `شريط العرض (${n}) يُظهر ${shown} من ${counted(all, 'شرائح', 'شريحة')} ${PHONE_AR}. السحب عليه في الاتجاهين لم يفعل شيئاً، ولا يوجد سهم أو نقطة تحرّكه: لا يمكن الوصول إلى بقية الشرائح.`,
  },
  {
    rule: 'mobile-keyboard-hides-field',
    re: /^On a 390px phone with the on-screen keyboard open \((\d+)px of the screen\), the field "(.*)", once focused, is under (.*), which stays fixed on the screen\.$/s,
    ar: (px, f, by) => `${KEYBOARD(px)}، الحقل "${f}" بعد التركيز عليه يقع تحت ${by}، وهو ثابت على الشاشة.`,
  },
  {
    rule: 'mobile-keyboard-hides-field',
    re: /^On a 390px phone with the on-screen keyboard open \((\d+)px of the screen\), the field "(.*)" stays out of view once focused, and scrolling does not bring it up\.$/s,
    ar: (px, f) => `${KEYBOARD(px)}، يبقى الحقل "${f}" خارج المنظور بعد التركيز عليه، والتمرير لا يُظهره.`,
  },
  {
    rule: 'mobile-keyboard-hides-submit',
    re: /^On a 390px phone with the on-screen keyboard open \((\d+)px of the screen\), the "(.*)" button is under (.*), which stays fixed on the screen\.$/s,
    ar: (px, b, by) => `${KEYBOARD(px)}، زر "${b}" يقع تحت ${by}، وهو ثابت على الشاشة.`,
  },
  {
    rule: 'mobile-keyboard-hides-submit',
    re: /^On a 390px phone with the on-screen keyboard open \((\d+)px of the screen\), scrolling does not bring the "(.*)" button into view\.$/s,
    ar: (px, b) => `${KEYBOARD(px)}، التمرير لا يُظهر زر "${b}".`,
  },
  {
    rule: 'mobile-form-field-unusable',
    re: /^On a 390px phone Proov could not type into (.*) \(hidden, covered or not editable\); on a computer the same form takes the entry\.$/s,
    ar: (f) => `${PHONE_AR} لم يستطع Proov الكتابة في ${namesAr(f)} (مخفي أو مغطّى أو غير قابل للتعديل)؛ وعلى الكمبيوتر يقبل النموذج نفسه الإدخال.`,
  },
  {
    rule: 'mobile-form-cant-send',
    re: /^On a computer the correct entry is sent\. On a 390px phone the same entry was typed, but pressing "(.*)" did not send it(: (.*) is on top of it|, and nothing was sent| \((.*)\))\.$/s,
    ar: (b, tail, top, why) => {
      const how = tail.startsWith(':') ? `: ${top} فوقه` : tail.startsWith(',') ? '، ولم يُرسَل شيء' : ` (${why})`;
      return `على الكمبيوتر يُرسَل الإدخال الصحيح. ${PHONE_AR} كُتب الإدخال نفسه، لكن الضغط على "${b}" لم يُرسله${how}.`;
    },
  },
  {
    rule: 'mobile-form-refuses-entry',
    re: /^The same correct entry is accepted by the form on a computer; on a 390px phone the form marks (.*) as wrong\.$/s,
    ar: (f) => `يقبل النموذج الإدخال الصحيح نفسه على الكمبيوتر؛ و${PHONE_AR} يَعُدّ النموذج ${namesAr(f)} خاطئاً.`,
  },
  {
    rule: 'mobile-login-fails',
    re: /^The same test account logs in on a computer\. On a 390px phone: (.*)$/s,
    ar: (m) => `حساب الاختبار نفسه يسجّل الدخول على الكمبيوتر. ${PHONE_AR}: ${m}`,
  },
  {
    rule: 'mobile-flow-fails',
    re: /^It runs to the end on a computer\. On a 390px phone: (.*)$/s,
    ar: (m) => `يكتمل حتى النهاية على الكمبيوتر. ${PHONE_AR}: ${m}`,
  },
);

const BY_RULE = new Map<string, Entry[]>();
for (const e of [...ENTRIES, ...PHONE_ENTRIES]) BY_RULE.set(e.rule, [...(BY_RULE.get(e.rule) ?? []), e]);

/** Rules with an Arabic detail (for tests and coverage). */
export const DETAIL_RULES: readonly string[] = [...new Set([...AS_IS, ...BY_RULE.keys()])];

/** Added by recheck.ts to a resource that failed once and loaded when fetched again. */
const RECHECKED = /\nFailed while the page loaded, worked when Proov fetched it again \(HTTP (\d+)\)\.$/;

/** The Arabic detail of a finding, or null (unknown rule, or a detail whose shape changed). `detail`
 *  is the text under the title — the finding's `actual` without its first line. */
export function arabicDetail(ruleId: string | undefined, detail: string): string | null {
  if (!ruleId) return null;
  let core = detail;
  let tail = '';
  const rechecked = RECHECKED.exec(core);
  if (rechecked) {
    core = core.slice(0, rechecked.index);
    tail = `\nفشل أثناء تحميل الصفحة، ونجح عندما طلبه Proov مرة أخرى (HTTP ${rechecked[1]}).`;
  }
  const curlAt = core.indexOf('\ncurl -X ');
  if (curlAt >= 0) {
    tail = `${core.slice(curlAt)}${tail}`;
    core = core.slice(0, curlAt);
  }
  // axe-core findings carry only the rule's reference page.
  if (AS_IS.has(ruleId) || (ruleId.startsWith('a11y-') && !BY_RULE.has(ruleId) && /^https:\/\/\S+$/.test(core))) return `${core}${tail}`;
  for (const e of BY_RULE.get(ruleId) ?? []) {
    const m = e.re.exec(core);
    if (m) {
      const ar = e.ar(...m.slice(1).map((g) => g ?? ''));
      return ar ? `${ar}${tail}` : null;
    }
  }
  return null;
}

/** What one form case's result says (pipeline/src/forms.ts judge, and the notes around it). */
const CASE_DETAIL_AR: Array<[RegExp, Build]> = [
  [/^A script error was thrown when the form was sent: (.*)$/s, (e) => `ظهر خطأ في السكربت عند إرسال النموذج: ${e}`],
  [/^The server failed with HTTP (\d+)\.$/, (st) => `فشل الخادم بالرمز HTTP ${st}.`],
  [/^Stopped(?: — (.+) marked as wrong)?\.$/s, (f) => `أُوقف${f ? ` — عُلِّم ${f} على أنه خاطئ` : ''}.`],
  [/^Nothing was sent and nothing on the page says what is wrong\.$/, () => 'لم يُرسَل شيء، ولا شيء في الصفحة يوضح الخطأ.'],
  [
    /^The page let it go out — Proov stopped it before the server\. Whether the server rejects it is not known \((.+)\)\.$/s,
    (why) => (WHY_NOT_SENT_AR[why] ? `سمحت الصفحة بخروجه — أوقفه Proov قبل الخادم. لا يُعرف إن كان الخادم سيرفضه (${WHY_NOT_SENT_AR[why]}).` : ''),
  ],
  [/^The server refused it \(HTTP (\d+)\)\.$/, (st) => `رفضه الخادم (HTTP ${st}).`],
  [/^The server refused it \(HTTP (\d+)\) but the page shows no message\.$/, (st) => `رفضه الخادم (HTTP ${st}) لكن الصفحة لا تعرض أي رسالة.`],
  [/^The server answered, and the page shows the error\.$/, () => 'أجاب الخادم، والصفحة تعرض الخطأ.'],
  [/^The server accepted it(?: \(HTTP (\d+)\))? — a wrong entry was saved\.$/, (st) => `قبِله الخادم${st ? ` (HTTP ${st})` : ''} — فحُفظ إدخال خاطئ.`],
  [/^(.+) (?:is|are) not marked required, but the form will not send without (?:it|them)\.$/s, (f) => `${f}: غير معلَّم بأنه إلزامي، لكن النموذج لا يُرسَل بدونه.`],
  [/^A correct entry was refused(?: — (.+) marked as wrong)?\. Proov's test value may not fit a rule the page does not state\.$/s, (f) => `رُفض إدخال صحيح${f ? ` — عُلِّم ${f} على أنه خاطئ` : ''}. قد لا توافق قيمة الاختبار من Proov قاعدة لا تذكرها الصفحة.`],
  [/^Proov could not fill (.+), so the form could not be sent\.$/s, (f) => `تعذّر على Proov تعبئة ${f}، فلم يُمكن إرسال النموذج.`],
  [/^Pressing the button did nothing: nothing was sent and no message appeared\.$/, () => 'الضغط على الزر لم يفعل شيئاً: لم يُرسَل شيء ولم تظهر أي رسالة.'],
  [/^Pressing "(.+)" changed the page but sent nothing and showed no message: it may add a row or a field to the form rather than save it\.$/s, (b) => `الضغط على "${b}" غيّر الصفحة لكنه لم يرسل شيئاً ولم يعرض أي رسالة: قد يضيف صفاً أو حقلاً إلى النموذج بدلاً من حفظه.`],
  [/^Accepted by the page \(not sent: (.+)\)\.$/s, (why) => (WHY_NOT_SENT_AR[why] ? `قبلته الصفحة (لم يُرسَل: ${WHY_NOT_SENT_AR[why]}).` : '')],
  [/^The server refused a correct entry \(HTTP (\d+)\)\.$/, (st) => `رفض الخادم إدخالاً صحيحاً (HTTP ${st}).`],
  [/^Sent and accepted(?: \(HTTP (\d+)\))?, but nothing on the page confirms it\.$/, (st) => `أُرسل وقُبل${st ? ` (HTTP ${st})` : ''}، لكن لا شيء في الصفحة يؤكّد ذلك.`],
  [/^Sent and accepted(?: \(HTTP (\d+)\))?\.$/, (st) => `أُرسل وقُبل${st ? ` (HTTP ${st})` : ''}.`],
  [/^The case could not run: (.*)$/s, (e) => `تعذّر تشغيل الحالة: ${e}`],
  [/^The form could not be found again on a fresh load\.$/, () => 'تعذّر العثور على النموذج مرة أخرى عند إعادة تحميل الصفحة.'],
  [/^The test account was logged out by the site and could not log in again\.$/, () => 'أخرج الموقع حساب الاختبار ولم يتمكن من تسجيل الدخول مرة أخرى.'],
];

/** A form case's result in Arabic, or null (an unknown shape stays English). The page's own
 *  words ("The page said …") and field names carry over unchanged. */
export function arabicCaseDetail(detail: string): string | null {
  let core = detail;
  let tail = '';
  if (core.endsWith(' (Not repeated on a second try.)')) {
    core = core.slice(0, -' (Not repeated on a second try.)'.length);
    tail = ' (لم يتكرر في المحاولة الثانية.)';
  }
  let said = '';
  core = core.replace(/ The page said: "(.*)"\.(?= |$)/s, (_m, words: string) => {
    said = saidAr(words);
    return '';
  });
  for (const [re, ar] of CASE_DETAIL_AR) {
    const m = re.exec(core);
    if (m) {
      const out = ar(...m.slice(1).map((g) => g ?? ''));
      return out ? `${out}${said}${tail}` : null;
    }
  }
  return null;
}


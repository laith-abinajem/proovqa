// Arabic finding titles. Detectors write titles in English; this table maps each rule's title
// shape to Arabic, carrying the dynamic parts (addresses, paths, field and form names, hosts,
// numbers, endpoints) over unchanged. A rule that is not listed, or a title whose shape no
// longer matches its entry, gives null — the caller then shows the English title.
// axe-core findings (`a11y-<axe id>`, `a11y-review-<axe id>`) are mapped by the axe rule id.

type Build = (...groups: string[]) => string;

interface Entry {
  rule: string;
  re: RegExp;
  ar: Build;
}

/** "5 أيام" for 3–10 (mod 100), "15 يوم" / "2.5 ثانية" otherwise; the number stays as written. */
export function counted(n: string, plural: string, singular: string): string {
  const k = Number(n) % 100;
  return `${n} ${Number.isInteger(k) && k >= 3 && k <= 10 ? plural : singular}`;
}

export const seconds = (n: string) => counted(n, 'ثوانٍ', 'ثانية');

// ---- live form tests: `Form "<button>" on <path>: <what happened>` ----

const formAr = (label: string, path: string) => `نموذج "${label}" في ${path}`;

/** The fixed names of Proov's own form cases; field names and test values stay as they are. */
const CASE_AR: Record<string, string> = {
  'Empty form': 'نموذج فارغ',
  'Only the required fields': 'الحقول الإلزامية فقط',
  'Spaces only in required fields': 'مسافات فقط في الحقول الإلزامية',
  'Arabic, emoji and quotes': 'نص عربي ورموز تعبيرية وعلامات اقتباس',
  'Complete, correct entry': 'إدخال كامل وصحيح',
  'Search for a word': 'البحث عن كلمة',
};

const CASE_NOTE_AR: Array<[RegExp, Build]> = [
  [/^(.+): a file of the wrong type$/s, (f) => `${f}: ملف من نوع غير مقبول`],
  [/^(.+): letters in a phone number$/s, (f) => `${f}: أحرف في رقم الهاتف`],
  [/^(.+): letters in number field$/s, (f) => `${f}: أحرف في حقل رقمي`],
  [/^(.+): missing @\/domain$/s, (f) => `${f}: بلا @ أو نطاق`],
  [/^(.+): non-http scheme$/s, (f) => `${f}: عنوان لا يبدأ بـ http`],
  [/^(.+): does not match the pattern (.+)$/s, (f, p) => `${f}: لا يطابق النمط ${p}`],
];

function caseAr(name: string): string {
  const fixed = CASE_AR[name];
  if (fixed) return fixed;
  for (const [re, ar] of CASE_NOTE_AR) {
    const m = re.exec(name);
    if (m) return ar(...m.slice(1).map((g) => g ?? ''));
  }
  return name;
}

/** A form case's name in Arabic ("Empty form" → "نموذج فارغ"), or null when there is none. */
export function arabicCaseName(name: string): string | null {
  const ar = caseAr(name);
  return ar === name ? null : ar;
}

/** `Form "<label>" on <path>: <tail>` — the label is matched lazily, the path has no spaces. */
const form = (tail: RegExp) => new RegExp(`^Form "(.*?)" on (\\S+): ${tail.source}$`, 's');

// ---- concurrency: `Page /path` for a page, `GET /api/x` for an endpoint ----

const whereAr = (where: string) => (where.startsWith('Page ') ? `الصفحة ${where.slice(5)}` : where);

const netAr: Build = (party, status, url) =>
  `${party === 'First-party' ? 'فشل تحميل مورد من الموقع نفسه' : 'فشل تحميل مورد خارجي'} (${status}): ${url}`;

const ON_GROUP_AR: Record<string, string> = { phones: 'الجوال', tablets: 'الأجهزة اللوحية', 'desktop screens': 'شاشات الحاسوب' };

const OVERFLOW_AR: Record<string, string> = {
  phones: 'الصفحة تتمرّر أفقياً على الجوال',
  tablets: 'الصفحة تتمرّر أفقياً على الأجهزة اللوحية',
  'desktop screens': 'الصفحة تتمرّر أفقياً على شاشات الحاسوب',
};

const ENTRIES: Entry[] = [
  // ---- detectors: seo ----
  { rule: 'seo-title-missing', re: /^Page has no <title>$/, ar: () => 'لا يوجد وسم <title> في الصفحة' },
  { rule: 'seo-meta-description-missing', re: /^Page has no meta description$/, ar: () => 'لا يوجد وصف meta description للصفحة' },
  { rule: 'seo-h1-missing', re: /^Page has no <h1>$/, ar: () => 'لا يوجد عنوان <h1> في الصفحة' },
  { rule: 'seo-h1-multiple', re: /^Page has (\d+) <h1> elements \(expected one\)$/, ar: (n) => `عدد عناوين <h1> في الصفحة: ${n} (المتوقع عنوان واحد)` },
  {
    rule: 'seo-structured-data-invalid',
    re: /^Structured data \(JSON-LD\) does not parse — search engines and AI assistants ignore it$/,
    ar: () => 'تعذّرت قراءة البيانات المنظّمة (JSON-LD) — تتجاهلها محركات البحث والمساعدات الذكية',
  },
  { rule: 'seo-structured-price-mismatch', re: /^The price in the structured data is not shown on the page$/, ar: () => 'السعر في البيانات المنظّمة غير معروض في الصفحة' },

  // ---- detectors: content, rtl ----
  { rule: 'content-placeholder', re: /^Placeholder\/garbage text in production: "(.*)"$/s, ar: (t) => `نص مؤقت أو تالف ظاهر في الموقع المنشور: "${t}"` },
  { rule: 'rtl-dir-missing', re: /^Arabic page has no dir="rtl" on <html>$/, ar: () => 'الصفحة العربية بلا dir="rtl" على <html>' },
  { rule: 'bidi-unisolated-run', re: /^Latin\/number run inside Arabic text is not bidi-isolated$/, ar: () => 'نص لاتيني أو أرقام داخل نص عربي دون عزل اتجاه (bidi)' },

  // ---- detectors: forms ----
  {
    rule: 'sec-insecure-form-action',
    re: /^Form on an https page submits to insecure http — data is sent unencrypted$/,
    ar: () => 'نموذج في صفحة https يُرسل إلى http غير الآمن — تُرسل البيانات دون تشفير',
  },
  {
    rule: 'form-no-submit',
    re: /^Form with (\d+) text fields has no submit button — pressing Enter may not submit it$/,
    ar: (n) => `نموذج بلا زر إرسال (عدد الحقول النصية: ${n}) — قد لا يُرسَل بالضغط على Enter`,
  },
  {
    rule: 'input-keyboard',
    re: /^Field "(.*)" opens the wrong mobile keyboard \(type=text, no inputmode\)$/s,
    ar: (f) => `الحقل "${f}" يفتح لوحة مفاتيح غير مناسبة على الجوال (type=text دون inputmode)`,
  },
  {
    rule: 'input-email-not-typed',
    re: /^Email field "(.*)" is type="text" — no format check and no email keyboard on phones$/s,
    ar: (f) => `حقل البريد "${f}" من نوع type="text" — لا تحقّق من الصيغة ولا لوحة مفاتيح البريد على الجوال`,
  },
  {
    rule: 'input-placeholder-only-label',
    re: /^Field "(.*)" is labelled only by its placeholder \("(.*)"\) — the hint disappears while typing$/s,
    ar: (f, p) => `تسمية الحقل "${f}" هي نصه الإرشادي فقط ("${p}") — يختفي التلميح أثناء الكتابة`,
  },
  { rule: 'input-no-label', re: /^Input "(.*)" has no label$/s, ar: (f) => `الحقل "${f}" بلا تسمية (label)` },

  // ---- detectors: headers ----
  { rule: 'sec-hsts-missing', re: /^Missing HSTS header on HTTPS$/, ar: () => 'ترويسة HSTS مفقودة على HTTPS' },
  { rule: 'sec-csp-missing', re: /^Missing Content-Security-Policy header$/, ar: () => 'ترويسة Content-Security-Policy مفقودة' },
  { rule: 'sec-nosniff-missing', re: /^Missing X-Content-Type-Options: nosniff$/, ar: () => 'ترويسة X-Content-Type-Options: nosniff مفقودة' },
  {
    rule: 'sec-clickjacking',
    re: /^No clickjacking protection \(X-Frame-Options or CSP frame-ancestors\)$/,
    ar: () => 'لا توجد حماية من اختطاف النقرات (X-Frame-Options أو CSP frame-ancestors)',
  },
  { rule: 'sec-cookie-httponly', re: /^Session cookie is missing the HttpOnly flag$/, ar: () => 'ملف تعريف ارتباط الجلسة بلا خاصية HttpOnly' },
  { rule: 'sec-cookie-secure', re: /^Session cookie is missing the Secure flag$/, ar: () => 'ملف تعريف ارتباط الجلسة بلا خاصية Secure' },

  // ---- detectors: hygiene, compromise ----
  {
    rule: 'golive-noindex',
    re: /^Home page tells search engines not to index it \(noindex\) — often a staging leftover$/,
    ar: () => 'الصفحة الرئيسية تطلب من محركات البحث عدم فهرستها (noindex) — غالباً من بقايا بيئة الاختبار',
  },
  {
    rule: 'seo-noindex-page',
    re: /^Page is hidden from search engines \(noindex\) — confirm this is intended$/,
    ar: () => 'الصفحة مخفية عن محركات البحث (noindex) — تأكّد أن ذلك مقصود',
  },
  {
    rule: 'responsive-no-viewport-meta',
    re: /^No <meta name="viewport"> — the page will render zoomed-out on phones$/,
    ar: () => 'لا يوجد <meta name="viewport"> — ستظهر الصفحة مصغّرة على الجوال',
  },
  {
    rule: 'seo-og-missing',
    re: /^Missing social preview tags \((.*)\) — links shared on WhatsApp\/social look bare$/,
    ar: (tags) => `وسوم معاينة المشاركة مفقودة (${tags}) — الروابط المشاركة على واتساب ومواقع التواصل تظهر بلا معاينة`,
  },
  {
    rule: 'golive-staging-text',
    re: /^Page text mentions staging\/test\/debug — check nothing from a test environment leaked$/,
    ar: () => 'نص الصفحة يذكر staging أو test أو debug — تأكّد أنه لم يتسرّب شيء من بيئة الاختبار',
  },
  { rule: 'compromise-cryptominer', re: /^Site may be hacked: a cryptocurrency-miner script is loaded$/, ar: () => 'قد يكون الموقع مخترقاً: يُحمَّل سكربت لتعدين العملات الرقمية' },
  { rule: 'compromise-hidden-spam-links', re: /^Site may be hacked: hidden spam links injected into the page$/, ar: () => 'قد يكون الموقع مخترقاً: روابط سبام مخفية حُقنت في الصفحة' },

  // ---- browser: console, network ----
  { rule: 'js-uncaught-error', re: /^Uncaught JavaScript error: (.*)$/s, ar: (e) => `خطأ JavaScript غير معالَج: ${e}` },
  {
    rule: 'js-third-party-error',
    re: /^Third-party script error \((.*?)\): (.*)$/s,
    ar: (from, e) => `خطأ في سكربت طرف ثالث (${from === 'an embedded frame' ? 'إطار مضمَّن في الصفحة' : from}): ${e}`,
  },
  { rule: 'net-4xx', re: /^(First-party|Third-party) resource failed \((\d+)\): (.*)$/s, ar: netAr },
  { rule: 'net-5xx', re: /^(First-party|Third-party) resource failed \((\d+)\): (.*)$/s, ar: netAr },
  {
    rule: 'sec-mixed-content',
    re: /^Mixed content: (\d+) resource\(s\) loaded over insecure http on an https page$/,
    ar: (n) => `محتوى مختلط: موارد تُحمَّل عبر http غير الآمن في صفحة https (العدد: ${n})`,
  },

  // ---- browser: performance ----
  {
    rule: 'perf-lcp-poor',
    re: /^Main content is slow to appear \(LCP over ([\d.]+) s, lab\)$/,
    ar: (n) => `المحتوى الرئيسي بطيء الظهور (LCP أكثر من ${seconds(n)}، قياس مختبري)`,
  },
  {
    rule: 'perf-lcp-needs-improvement',
    re: /^Main content could appear faster \(LCP over ([\d.]+) s, lab\)$/,
    ar: (n) => `يمكن أن يظهر المحتوى الرئيسي أسرع (LCP أكثر من ${seconds(n)}، قياس مختبري)`,
  },
  { rule: 'perf-cls-poor', re: /^Layout jumps while loading \(CLS over ([\d.]+), lab\)$/, ar: (n) => `التخطيط يقفز أثناء التحميل (CLS أكثر من ${n}، قياس مختبري)` },
  {
    rule: 'perf-cls-needs-improvement',
    re: /^Some layout shift while loading \(CLS over ([\d.]+), lab\)$/,
    ar: (n) => `إزاحة في التخطيط أثناء التحميل (CLS أكثر من ${n}، قياس مختبري)`,
  },
  {
    rule: 'perf-ttfb-slow',
    re: /^Server responds slowly \(over ([\d.]+) s to first byte, lab\)$/,
    ar: (n) => `الخادم بطيء الاستجابة (أكثر من ${seconds(n)} حتى أول بايت، قياس مختبري)`,
  },
  { rule: 'perf-page-heavy', re: /^Very heavy page \(over ([\d.]+) MB transferred\)$/, ar: (n) => `صفحة ثقيلة جداً (تنقل أكثر من ${n} MB)` },
  { rule: 'perf-page-heavy', re: /^Heavy page \(over ([\d.]+) MB transferred\)$/, ar: (n) => `صفحة ثقيلة (تنقل أكثر من ${n} MB)` },
  { rule: 'perf-many-requests', re: /^Too many network requests \(over (\d+) per page\)$/, ar: (n) => `طلبات شبكة كثيرة جداً (أكثر من ${n} في الصفحة)` },
  { rule: 'perf-lcp-slow-4g', re: /^Main content appears slowly on a phone on 4G$/, ar: () => 'المحتوى الرئيسي يظهر ببطء على جوال بشبكة 4G' },
  { rule: 'perf-third-party-render-blocking', re: /^A third-party script blocks the page from showing$/, ar: () => 'سكربت خارجي يمنع ظهور الصفحة حتى يُحمَّل' },

  // ---- browser: interaction, layout, resilience ----
  { rule: 'ui-dead-click', re: /^Control does nothing when clicked: "(.*)"$/s, ar: (l) => `العنصر لا يفعل شيئاً عند النقر عليه: "${l}"` },
  { rule: 'ui-error-after-click', re: /^Clicking "(.*)" ends in an error$/s, ar: (l) => `النقر على "${l}" ينتهي بخطأ` },
  { rule: 'list-search-misses-row', re: /^Search does not find a row the list shows: "(.*)"$/s, ar: (l) => `البحث لا يجد صفاً تعرضه القائمة: "${l}"` },
  { rule: 'list-search-does-nothing', re: /^Searching the list does not narrow it: "(.*)"$/s, ar: (l) => `البحث في القائمة لا يضيّقها: "${l}"` },
  { rule: 'responsive-overflow', re: /^Page scrolls sideways on (phones|tablets|desktop screens)$/, ar: (g) => OVERFLOW_AR[g] ?? '' },
  { rule: 'engine-controls-missing', re: /^Buttons and links Chrome shows are missing in (.+)$/s, ar: (n) => `أزرار وروابط يعرضها Chrome مفقودة في ${n}` },
  { rule: 'layout-text-overlap', re: /^Text is drawn over other text on (phones|tablets|desktop screens)$/, ar: (g) => `نصّ مرسوم فوق نصّ آخر على ${ON_GROUP_AR[g] ?? g}` },
  { rule: 'ui-stuck-loading', re: /^A loading indicator never goes away$/, ar: () => 'مؤشر التحميل لا يختفي أبداً' },
  { rule: 'ui-back-button-trapped', re: /^The Back button does not leave the page$/, ar: () => 'زر الرجوع لا يغادر الصفحة' },
  { rule: 'engine-looks-different', re: /^The page looks different in (.+) than in Chrome$/, ar: (e) => `تبدو الصفحة في ${e} مختلفة عنها في Chrome` },
  { rule: 'media-wont-play', re: /^A video does not play$/, ar: () => 'فيديو لا يعمل' },
  { rule: 'media-wont-play', re: /^A sound file does not play$/, ar: () => 'ملف صوتي لا يعمل' },
  { rule: 'media-autoplay-not-muted', re: /^A video set to play by itself is not muted, so browsers do not start it$/, ar: () => 'فيديو مضبوط ليعمل تلقائياً وصوته غير مكتوم، فلا تشغّله المتصفحات' },
  { rule: 'media-embed-unavailable', re: /^An embedded (YouTube|Vimeo) video is unavailable$/, ar: (p) => `فيديو ${p} مضمَّن غير متاح` },
  { rule: 'time-shown-in-utc', re: /^Times are shown in UTC, not in the visitor’s time$/, ar: () => 'الأوقات تظهر بتوقيت UTC لا بتوقيت الزائر' },
  // phones, by touch (browser/src/phone.ts, pipeline forms.ts and scan.ts)
  { rule: 'mobile-nav-missing', re: /^On phones the menu links are hidden and no button shows them$/, ar: () => 'على الهاتف تختفي روابط القائمة ولا يوجد زر يُظهرها' },
  { rule: 'mobile-menu-wont-open', re: /^The menu button does nothing on phones$/, ar: () => 'زر القائمة لا يفعل شيئاً على الهاتف' },
  { rule: 'mobile-menu-covered', re: /^The phone menu opens behind the page$/, ar: () => 'قائمة الهاتف تُفتح خلف الصفحة' },
  { rule: 'mobile-menu-wont-close', re: /^The phone menu does not close$/, ar: () => 'قائمة الهاتف لا تُغلق' },
  { rule: 'mobile-carousel-no-swipe', re: /^A slider does not move when swiped on a phone$/, ar: () => 'شريط العرض لا يتحرّك عند السحب على الهاتف' },
  { rule: 'mobile-carousel-stuck', re: /^A slider cannot be moved on a phone$/, ar: () => 'لا يمكن تحريك شريط العرض على الهاتف' },
  { rule: 'mobile-keyboard-hides-field', re: form(/the phone keyboard hides "(.*)"/), ar: (l, p, f) => `${formAr(l, p)}: لوحة مفاتيح الهاتف تُخفي "${f}"` },
  { rule: 'mobile-keyboard-hides-submit', re: form(/with the phone keyboard open, the "(.*)" button cannot be reached/), ar: (l, p, b) => `${formAr(l, p)}: مع فتح لوحة مفاتيح الهاتف لا يمكن الوصول إلى زر "${b}"` },
  { rule: 'mobile-form-field-unusable', re: form(/"(.*)" cannot be filled in on a phone/), ar: (l, p, f) => `${formAr(l, p)}: لا يمكن ملء "${f}" على الهاتف` },
  { rule: 'mobile-form-cant-send', re: form(/the form cannot be sent on a phone/), ar: (l, p) => `${formAr(l, p)}: لا يمكن إرسال النموذج على الهاتف` },
  { rule: 'mobile-form-refuses-entry', re: form(/on a phone the form marks "(.*)" as wrong/), ar: (l, p, f) => `${formAr(l, p)}: على الهاتف يَعُدّ النموذج "${f}" خاطئاً` },
  { rule: 'mobile-login-fails', re: /^Logging in as "(.*)" fails on a phone$/s, ar: (r) => `تسجيل الدخول بحساب "${r}" يفشل على الهاتف` },
  {
    rule: 'mobile-flow-fails',
    re: /^Recorded flow "(.*)" stops on a phone at step (\d+): (.+)$/s,
    ar: (name, step, what) => `المسار المسجَّل "${name}" يتوقّف على الهاتف عند الخطوة ${step}: ${what}`,
  },
  { rule: 'ui-page-wont-scroll', re: /^The page does not scroll$/, ar: () => 'الصفحة لا تتمرّر' },
  { rule: 'ui-scroll-jumps-back', re: /^The page jumps back to the top after scrolling$/, ar: () => 'الصفحة تعود إلى الأعلى بعد التمرير' },
  { rule: 'functional-breaks-without-third-party', re: /^The page stops working when (.+) does not load$/s, ar: (h) => `الصفحة تتعطّل عندما لا يُحمَّل ${h}` },

  // ---- browser: accessibility (Proov's own checks) ----
  {
    rule: 'a11y-contrast-non-latin',
    re: /^Low text contrast on non-Latin \(e\.g\. Arabic\) text: ([\d.]+):1 \(needs ([\d.]+):1\)$/,
    ar: (r, need) => `تباين ضعيف في نص غير لاتيني (مثل العربي): ${r}:1 (المطلوب ${need}:1)`,
  },
  { rule: 'a11y-color-contrast-dark', re: /^Text has too little contrast in dark mode$/, ar: () => 'تباين النص ضعيف في الوضع الداكن' },
  { rule: 'a11y-motion-ignores-reduce', re: /^Animations keep running when the visitor asks for less motion$/, ar: () => 'الحركات تستمر رغم أن الزائر طلب تقليل الحركة' },

  // ---- browser: a visitor with Saudi settings (Arabic, Riyadh time) ----
  { rule: 'i18n-page-fails-locale', re: /^Page does not open for visitors with Saudi Arabic settings$/, ar: () => 'الصفحة لا تفتح لزوار بإعدادات عربية سعودية' },
  { rule: 'i18n-broken-text-locale', re: /^Shows "(.+)" to visitors with Saudi Arabic settings$/s, ar: (t) => `تظهر "${t}" لزوار بإعدادات عربية سعودية` },
  { rule: 'i18n-script-error-locale', re: /^A script fails only for visitors with Saudi Arabic settings$/, ar: () => 'سكربت يتعطّل فقط لزوار بإعدادات عربية سعودية' },
  { rule: 'i18n-hijri-dates-locale', re: /^Dates change to the Hijri calendar for visitors with Saudi Arabic settings$/, ar: () => 'التواريخ تتحوّل إلى التقويم الهجري لزوار بإعدادات عربية سعودية' },

  // ---- browser: front-end libraries with published advisories ----
  { rule: 'sec-vulnerable-library', re: /^(.+) has published security flaws$/s, ar: (lib) => `مكتبة ${lib} فيها ثغرات أمنية منشورة` },

  // ---- browser: privacy ----
  { rule: 'privacy-tracking-before-consent', re: /^Visitors are tracked before they answer the cookie banner$/, ar: () => 'يُتتبَّع الزوار قبل أن يجيبوا على شريط ملفات تعريف الارتباط' },
  {
    rule: 'privacy-tracking-without-consent',
    re: /^Visitors are tracked and the site asks no cookie consent$/,
    ar: () => 'يُتتبَّع الزوار ولا يطلب الموقع موافقتهم على ملفات تعريف الارتباط',
  },
  { rule: 'privacy-policy-link-missing', re: /^No link to a privacy policy on the home page$/, ar: () => 'لا يوجد رابط لسياسة الخصوصية في الصفحة الرئيسية' },

  // ---- pipeline: site checks ----
  { rule: 'golive-ssl-expired', re: /^TLS certificate expired (\d+) day\(s\) ago$/, ar: (n) => `انتهت صلاحية شهادة TLS منذ ${counted(n, 'أيام', 'يوم')}` },
  { rule: 'golive-ssl-expiring', re: /^TLS certificate expires in (-?\d+) day\(s\)$/, ar: (n) => `تنتهي صلاحية شهادة TLS خلال ${counted(n, 'أيام', 'يوم')}` },
  { rule: 'golive-ssl-invalid', re: /^TLS certificate is not valid \((.*)\)$/s, ar: (e) => `شهادة TLS غير صالحة (${e})` },
  { rule: 'golive-not-https', re: /^Site is served over plain http \(no encryption\)$/, ar: () => 'الموقع يُقدَّم عبر http عادي (دون تشفير)' },
  { rule: 'golive-no-https-redirect', re: /^http:\/\/ version of the site does not redirect to https:\/\/$/, ar: () => 'نسخة http:// من الموقع لا تحوّل إلى https://' },
  { rule: 'golive-soft-404', re: /^Unknown URLs return 200 instead of 404 \(soft 404\)$/, ar: () => 'العناوين غير الموجودة تُرجع 200 بدلاً من 404 (soft 404)' },
  {
    rule: 'golive-robots-disallow-all',
    re: /^robots\.txt blocks the entire site from search engines \(Disallow: \/\)$/,
    ar: () => 'ملف robots.txt يحجب الموقع بالكامل عن محركات البحث (Disallow: /)',
  },
  { rule: 'seo-ai-crawlers-blocked', re: /^robots\.txt shuts AI crawlers out of the whole site$/, ar: () => 'ملف robots.txt يمنع زواحف الذكاء الاصطناعي من الموقع بالكامل' },
  { rule: 'golive-no-sitemap', re: /^No sitemap\.xml found$/, ar: () => 'لم يُعثر على sitemap.xml' },
  {
    rule: 'golive-no-favicon',
    re: /^No favicon — browser tabs and bookmarks show a blank icon$/,
    ar: () => 'لا توجد أيقونة للموقع (favicon) — تظهر أيقونة فارغة في تبويبات المتصفح والمفضّلة',
  },
  { rule: 'link-broken-internal', re: /^Broken internal link \((\d+)\): (.*)$/s, ar: (s, u) => `رابط داخلي معطّل (${s}): ${u}` },
  { rule: 'link-broken-external', re: /^Dead external link \((\d+)\): (.*)$/s, ar: (s, u) => `رابط خارجي لا يعمل (${s}): ${u}` },

  // ---- pipeline: other browsers ----
  { rule: 'browser-page-fails', re: /^Page does not load in (.+)$/s, ar: (b) => `الصفحة لا تُحمَّل في ${b}` },

  // ---- pipeline: live form tests ----
  { rule: 'form-script-error', re: form(/script error when sending "(.*)"/), ar: (l, p, c) => `${formAr(l, p)}: خطأ في السكربت عند إرسال "${caseAr(c)}"` },
  {
    rule: 'form-server-error',
    re: form(/the server fails \(HTTP (\d+)\) on "(.*)"/),
    ar: (l, p, s, c) => `${formAr(l, p)}: يفشل الخادم (HTTP ${s}) عند "${caseAr(c)}"`,
  },
  {
    rule: 'form-error-not-shown',
    re: form(/no error message when the entry is wrong \("(.*)"\)/),
    ar: (l, p, c) => `${formAr(l, p)}: لا تظهر رسالة خطأ عند إدخال قيمة خاطئة ("${caseAr(c)}")`,
  },
  {
    rule: 'form-error-not-shown',
    re: form(/no error message when the server refuses "(.*)"/),
    ar: (l, p, c) => `${formAr(l, p)}: لا تظهر رسالة خطأ عندما يرفض الخادم "${caseAr(c)}"`,
  },
  { rule: 'form-validation-missing', re: form(/the page does not stop "(.*)"/), ar: (l, p, c) => `${formAr(l, p)}: الصفحة لا تمنع "${caseAr(c)}"` },
  { rule: 'form-invalid-accepted', re: form(/the server accepts "(.*)"/), ar: (l, p, c) => `${formAr(l, p)}: الخادم يقبل "${caseAr(c)}"` },
  {
    rule: 'form-optional-required',
    re: form(/"(.*)" is required but not marked as required/),
    ar: (l, p, f) => `${formAr(l, p)}: "${f}" إلزامي لكنه غير معلَّم كإلزامي`,
  },
  { rule: 'form-valid-refused', re: form(/a correct entry is refused \("(.*)"\)/), ar: (l, p, c) => `${formAr(l, p)}: يُرفض إدخال صحيح ("${caseAr(c)}")` },
  {
    rule: 'form-valid-refused',
    re: form(/the server refuses a correct entry \("(.*)"\)/),
    ar: (l, p, c) => `${formAr(l, p)}: الخادم يرفض إدخالاً صحيحاً ("${caseAr(c)}")`,
  },
  { rule: 'form-submit-does-nothing', re: form(/pressing "(.*)" does nothing/), ar: (l, p, b) => `${formAr(l, p)}: الضغط على "${b}" لا يفعل شيئاً` },
  { rule: 'form-no-confirmation', re: form(/saved, but the page does not confirm it/), ar: (l, p) => `${formAr(l, p)}: حُفظ الإدخال لكن الصفحة لا تؤكّد ذلك` },
  { rule: 'form-saved-text-changed', re: form(/saved text comes back changed/), ar: (l, p) => `${formAr(l, p)}: النص المحفوظ يعود متغيّراً` },
  { rule: 'form-saved-not-found', re: form(/a saved entry is not at the address the site gave/), ar: (l, p) => `${formAr(l, p)}: الإدخال المحفوظ ليس في العنوان الذي ذكره الموقع` },
  // several users saving at once, and rate limits (pipeline/src/forms.ts)
  { rule: 'conc-write-errors', re: form(/saving fails when several users send it at once/), ar: (l, p) => `${formAr(l, p)}: يفشل الحفظ عندما يرسله عدة مستخدمين في وقت واحد` },
  {
    rule: 'conc-write-duplicates',
    re: form(/the same entry is saved more than once when several users send it at once/),
    ar: (l, p) => `${formAr(l, p)}: يُحفظ الإدخال نفسه أكثر من مرة عندما يرسله عدة مستخدمين في وقت واحد`,
  },
  { rule: 'form-double-submit', re: form(/pressing "(.*)" twice quickly saves the entry twice/), ar: (l, p, b) => `${formAr(l, p)}: الضغط على "${b}" مرتين بسرعة يحفظ الإدخال مرتين` },
  { rule: 'sec-no-login-rate-limit', re: form(/no limit on wrong login attempts/), ar: (l, p) => `${formAr(l, p)}: لا حدّ لمحاولات الدخول الخاطئة` },
  { rule: 'sec-no-reset-rate-limit', re: form(/no limit on password-reset requests/), ar: (l, p) => `${formAr(l, p)}: لا حدّ لطلبات استعادة كلمة المرور` },

  // ---- pipeline: speed history ----
  { rule: 'perf-slower-than-usual', re: /^Page is slower than in earlier scans$/, ar: () => 'الصفحة أبطأ مما كانت في الفحوص السابقة' },
  { rule: 'perf-heavier-than-usual', re: /^Page is much heavier than in earlier scans$/, ar: () => 'الصفحة أثقل بكثير مما كانت في الفحوص السابقة' },

  // ---- pipeline: several users at once ----
  {
    rule: 'conc-login-fails',
    re: /^Logging in from several places at once fails for some \("(.*)" account\)$/s,
    ar: (r) => `بعض محاولات تسجيل الدخول من عدة أماكن في آن واحد تفشل (حساب "${r}")`,
  },
  {
    rule: 'conc-single-session',
    re: /^Logging in again ends the other sessions of the account \("(.*)"\)$/s,
    ar: (r) => `تسجيل الدخول مجدداً يُنهي الجلسات الأخرى للحساب ("${r}")`,
  },
  { rule: 'conc-errors', re: /^Fails when several users use it at once: (.+)$/s, ar: (w) => `يفشل عند استخدام عدة مستخدمين له في آن واحد: ${whereAr(w)}` },
  { rule: 'conc-slow', re: /^Slows down sharply when several users use it at once: (.+)$/s, ar: (w) => `يتباطأ بشدة عند استخدام عدة مستخدمين له في آن واحد: ${whereAr(w)}` },
  {
    rule: 'flow-failed',
    re: /^Recorded flow "(.*)" fails at step (\d+): (.+)$/s,
    ar: (name, step, what) => `المسار المسجَّل "${name}" يفشل عند الخطوة ${step}: ${what}`,
  },
  { rule: 'change-check-failed', re: /^The change does not work: (.+)$/s, ar: (name) => `التغيير لا يعمل: ${name}` },
  { rule: 'content-broken-value', re: /^A page shows "(.+)" where a value belongs$/s, ar: (v) => `تعرض صفحة "${v}" في مكان قيمة` },
  { rule: 'form-saved-field-lost', re: form(/"(.*)" is not saved/), ar: (l, p, f) => `${formAr(l, p)}: لا يُحفظ "${f}"` },
  { rule: 'api-other-account-data', re: /^(.+) shows another account's data$/s, ar: (w) => `${w} يعرض بيانات حساب آخر` },
  { rule: 'value-differs-across-pages', re: /^The same item shows a different amount on two pages(?:: (.+))?$/s, ar: (name) => `العنصر نفسه يظهر بمبلغ مختلف في صفحتين${name ? `: ${name}` : ''}` },
  { rule: 'auth-login-refused', re: /^The saved "(.+)" login was refused$/s, ar: (r) => `رُفض تسجيل الدخول المحفوظ "${r}"` },
  { rule: 'auth-wrong-password-accepted', re: /^A wrong password signs in to the "(.+)" account$/s, ar: (r) => `كلمة مرور خاطئة تسجّل الدخول إلى الحساب "${r}"` },
  { rule: 'auth-page-open', re: /^A signed-in page opens with no login: (.+)$/s, ar: (p) => `صفحة تتطلب تسجيل الدخول تُفتح دونه: ${p}` },
  { rule: 'auth-session-survives', re: /^A page still opens after the session has ended: (.+)$/s, ar: (p) => `صفحة ما زالت تُفتح بعد انتهاء الجلسة: ${p}` },
  { rule: 'auth-logout-keeps-session', re: /^Log out does not end the session: "(.+)"$/s, ar: (r) => `تسجيل الخروج لا ينهي الجلسة: "${r}"` },
  { rule: 'auth-back-after-logout', re: /^Back reopens a signed-in page after logging out: (.+)$/s, ar: (p) => `زر الرجوع يعيد فتح صفحة تتطلب تسجيل الدخول بعد الخروج: ${p}` },
  { rule: 'auth-role-reach', re: /^"(.+?)" can open a page only "(.+?)" reached: (.+)$/s, ar: (b, a, p) => `يستطيع "${b}" فتح صفحة لم يصل إليها إلا "${a}": ${p}` },
  { rule: 'api-check-failed', re: /^The API does not do what the change promised: (.+)$/s, ar: (name) => `الـ API لا يفعل ما وعد به التغيير: ${name}` },
  { rule: 'api-bad-input-server-error', re: /^(.+) answers a server error on bad input$/s, ar: (w) => `${w} يردّ بخطأ في الخادم عند إدخال غير صالح` },
  { rule: 'api-open-without-login', re: /^(.+) answers without a login$/s, ar: (w) => `${w} يجيب دون تسجيل الدخول` },
  { rule: 'api-accepts-bad-input', re: /^(.+) accepts bad input$/s, ar: (w) => `${w} يقبل إدخالاً غير صالح` },
  {
    rule: 'conc-sessions-ended',
    re: /^Sessions ended while several users were using the site$/,
    ar: () => 'انتهت جلسات الدخول بينما كان عدة مستخدمين يستخدمون الموقع',
  },
  {
    rule: 'conc-rate-limited',
    re: /^The site refuses requests \(HTTP 429\) when several users are active at once$/,
    ar: () => 'الموقع يرفض الطلبات (HTTP 429) عند نشاط عدة مستخدمين في آن واحد',
  },

  // ---- api-testing ----
  { rule: 'api-slow', re: /^Slow API endpoint: (.+)$/s, ar: (w) => `نقطة نهاية API بطيئة: ${w}` },
  { rule: 'api-error-details', re: /^API error answer shows internal details: (.+)$/s, ar: (w) => `رد الخطأ من API يكشف تفاصيل داخلية: ${w}` },
  { rule: 'api-secret-fields', re: /^API answer includes secret fields: (.+)$/s, ar: (w) => `رد API يتضمّن حقولاً سرية: ${w}` },
  { rule: 'api-credential-in-url', re: /^Credentials sent in an API address: (.+)$/s, ar: (w) => `بيانات اعتماد مُرسلة في عنوان API: ${w}` },
  { rule: 'api-contract-changed', re: /^API answer structure changed since the last scan: (.+)$/s, ar: (w) => `تغيّرت بنية رد API منذ الفحص السابق: ${w}` },
  { rule: 'api-auth-not-enforced', re: /^(.+) answers without a login that the API description requires$/s, ar: (p) => `${p} يجيب دون تسجيل الدخول الذي يشترطه وصف الـ API` },
  { rule: 'api-spec-server-error', re: /^(.+) fails with a server error$/s, ar: (p) => `${p} يفشل بخطأ في الخادم` },
  { rule: 'api-spec-mismatch', re: /^(.+) answers differently from its API description$/s, ar: (p) => `${p} يجيب بشكل يخالف وصف الـ API الخاص به` },
];

const BY_RULE = new Map<string, Entry[]>();
for (const e of ENTRIES) BY_RULE.set(e.rule, [...(BY_RULE.get(e.rule) ?? []), e]);

/** axe-core rules (4.10) by id: the Arabic of axe's English `help` text. */
const AXE_AR: Record<string, string> = {
  accesskeys: 'يجب أن تكون قيمة السمة accesskey فريدة',
  'area-alt': 'يجب أن يكون لعناصر <area> النشطة نص بديل',
  'aria-allowed-attr': 'يجب ألا تستخدم العناصر إلا سمات ARIA المدعومة',
  'aria-allowed-role': 'يجب أن يكون دور ARIA مناسباً للعنصر',
  'aria-braille-equivalent': 'يجب أن يكون لسمات aria-braille مقابل بغير برايل',
  'aria-command-name': 'يجب أن يكون لأوامر ARIA اسم يمكن الوصول إليه',
  'aria-conditional-attr': 'يجب استخدام سمات ARIA كما هو محدد لدور العنصر',
  'aria-deprecated-role': 'يجب عدم استخدام أدوار ARIA المهملة',
  'aria-dialog-name': 'يجب أن يكون لعناصر dialog وalertdialog اسم يمكن الوصول إليه',
  'aria-hidden-body': 'يجب ألا تُوضع aria-hidden="true" على body المستند',
  'aria-hidden-focus': 'يجب ألا يقبل العنصر المخفي عبر ARIA التركيز أو يحتوي على عناصر تقبله',
  'aria-input-field-name': 'يجب أن يكون لحقول الإدخال في ARIA اسم يمكن الوصول إليه',
  'aria-meter-name': 'يجب أن يكون لعناصر meter في ARIA اسم يمكن الوصول إليه',
  'aria-progressbar-name': 'يجب أن يكون لأشرطة التقدم (progressbar) اسم يمكن الوصول إليه',
  'aria-prohibited-attr': 'يجب ألا تستخدم العناصر إلا سمات ARIA المسموح بها',
  'aria-required-attr': 'يجب توفير سمات ARIA الإلزامية',
  'aria-required-children': 'بعض أدوار ARIA يجب أن تحتوي على عناصر فرعية محددة',
  'aria-required-parent': 'بعض أدوار ARIA يجب أن تكون داخل عناصر أب محددة',
  'aria-roledescription': 'يجب أن تكون aria-roledescription على عناصر لها دور دلالي',
  'aria-roles': 'يجب أن تكون أدوار ARIA المستخدمة بقيم صالحة',
  'aria-text': 'يجب ألا يحتوي "role=text" على عناصر تقبل التركيز',
  'aria-toggle-field-name': 'يجب أن يكون لحقول التبديل في ARIA اسم يمكن الوصول إليه',
  'aria-tooltip-name': 'يجب أن يكون للتلميحات (tooltip) في ARIA اسم يمكن الوصول إليه',
  'aria-treeitem-name': 'يجب أن يكون لعناصر treeitem في ARIA اسم يمكن الوصول إليه',
  'aria-valid-attr-value': 'يجب أن تكون قيم سمات ARIA صالحة',
  'aria-valid-attr': 'يجب أن تكون أسماء سمات ARIA صالحة',
  'audio-caption': 'يجب أن يكون لعناصر <audio> مسار ترجمة نصية (captions)',
  'autocomplete-valid': 'يجب استخدام السمة autocomplete بشكل صحيح',
  'avoid-inline-spacing': 'يجب أن يكون تباعد النص المضمّن قابلاً للتعديل بأنماط مخصصة',
  blink: 'عناصر <blink> مهملة ويجب عدم استخدامها',
  'button-name': 'يجب أن يكون للأزرار نص واضح',
  bypass: 'يجب أن توفّر الصفحة طريقة لتخطّي الأجزاء المتكررة',
  'color-contrast-enhanced': 'يجب أن تحقق العناصر الحد المعزَّز لنسبة تباين الألوان',
  'color-contrast': 'يجب أن تحقق العناصر الحد الأدنى لنسبة تباين الألوان',
  'css-orientation-lock': 'يجب ألا تقفل استعلامات CSS Media اتجاه الشاشة',
  'definition-list': 'يجب ألا تحتوي عناصر <dl> مباشرةً إلا على مجموعات <dt> و<dd> مرتبة أو عناصر <script> أو <template> أو <div>',
  dlitem: 'يجب أن تكون عناصر <dt> و<dd> داخل <dl>',
  'document-title': 'يجب أن يحتوي المستند على عنصر <title> للمساعدة في التنقل',
  'duplicate-id-active': 'يجب أن تكون معرّفات (id) العناصر النشطة فريدة',
  'duplicate-id-aria': 'يجب أن تكون المعرّفات المستخدمة في ARIA والتسميات فريدة',
  'duplicate-id': 'يجب أن تكون قيمة السمة id فريدة',
  'empty-heading': 'يجب ألا تكون العناوين فارغة',
  'empty-table-header': 'يجب ألا يكون نص رأس الجدول فارغاً',
  'focus-order-semantics': 'يجب أن يكون للعناصر في ترتيب التركيز دور مناسب',
  'form-field-multiple-labels': 'يجب ألا يكون لحقل النموذج أكثر من عنصر label',
  'frame-focusable-content': 'يجب ألا يكون tabindex=-1 على الإطارات التي تحتوي عناصر تقبل التركيز',
  'frame-tested': 'يجب فحص الإطارات باستخدام axe-core',
  'frame-title-unique': 'يجب أن يكون لكل إطار سمة title فريدة',
  'frame-title': 'يجب أن يكون للإطارات اسم يمكن الوصول إليه',
  'heading-order': 'يجب ألا تزيد مستويات العناوين إلا بمقدار مستوى واحد',
  'hidden-content': 'يجب تحليل المحتوى المخفي في الصفحة',
  'html-has-lang': 'يجب أن يحتوي عنصر <html> على السمة lang',
  'html-lang-valid': 'يجب أن تكون قيمة السمة lang في <html> صالحة',
  'html-xml-lang-mismatch': 'يجب أن تتطابق اللغة الأساسية في lang وxml:lang لعناصر HTML',
  'identical-links-same-purpose': 'يجب أن يكون للروابط ذات الاسم نفسه غرض متشابه',
  'image-alt': 'يجب أن يكون للصور نص بديل',
  'image-redundant-alt': 'يجب ألا يتكرر النص البديل للصور كنص في الصفحة',
  'input-button-name': 'يجب أن يكون لأزرار الإدخال نص واضح',
  'input-image-alt': 'يجب أن يكون للأزرار المصوّرة نص بديل',
  'label-content-name-mismatch': 'يجب أن يكون النص الظاهر للعنصر جزءاً من اسمه الذي يمكن الوصول إليه',
  'label-title-only': 'يجب أن يكون لعناصر النموذج تسمية ظاهرة',
  label: 'يجب أن يكون لعناصر النموذج تسميات',
  'landmark-banner-is-top-level': 'يجب ألا تكون المنطقة الإرشادية banner داخل منطقة إرشادية أخرى',
  'landmark-complementary-is-top-level': 'يجب ألا يكون aside داخل منطقة إرشادية أخرى',
  'landmark-contentinfo-is-top-level': 'يجب ألا تكون المنطقة الإرشادية contentinfo داخل منطقة إرشادية أخرى',
  'landmark-main-is-top-level': 'يجب ألا تكون المنطقة الإرشادية main داخل منطقة إرشادية أخرى',
  'landmark-no-duplicate-banner': 'يجب ألا يحتوي المستند على أكثر من منطقة إرشادية banner واحدة',
  'landmark-no-duplicate-contentinfo': 'يجب ألا يحتوي المستند على أكثر من منطقة إرشادية contentinfo واحدة',
  'landmark-no-duplicate-main': 'يجب ألا يحتوي المستند على أكثر من منطقة إرشادية main واحدة',
  'landmark-one-main': 'يجب أن يحتوي المستند على منطقة إرشادية main واحدة',
  'landmark-unique': 'يجب أن يكون لكل منطقة إرشادية دور فريد أو مزيج فريد من الدور والتسمية والعنوان (أي الاسم الذي يمكن الوصول إليه)',
  'link-in-text-block': 'يجب أن تتميّز الروابط دون الاعتماد على اللون',
  'link-name': 'يجب أن يكون للروابط نص واضح',
  list: 'يجب ألا تحتوي <ul> و<ol> مباشرةً إلا على عناصر <li> أو <script> أو <template>',
  listitem: 'يجب أن تكون عناصر <li> داخل <ul> أو <ol>',
  marquee: 'عناصر <marquee> مهملة ويجب عدم استخدامها',
  'meta-refresh-no-exceptions': 'يجب عدم استخدام التحديث المؤجَّل للصفحة',
  'meta-refresh': 'يجب عدم استخدام تحديث مؤجَّل للصفحة أقل من 20 ساعة',
  'meta-viewport-large': 'يجب أن يتمكن المستخدمون من تكبير النص حتى 500%',
  'meta-viewport': 'يجب عدم تعطيل التكبير والتصغير',
  'nested-interactive': 'يجب ألا تتداخل عناصر التحكم التفاعلية',
  'no-autoplay-audio': 'يجب ألا تعمل عناصر <video> أو <audio> بالصوت تلقائياً',
  'object-alt': 'يجب أن يكون لعناصر <object> نص بديل',
  'p-as-heading': 'يجب عدم استخدام عناصر <p> المنسّقة كعناوين',
  'page-has-heading-one': 'يجب أن تحتوي الصفحة على عنوان من المستوى الأول',
  'presentation-role-conflict': 'يجب أن تُتجاهل العناصر المعلَّمة كعرضية (presentational) دائماً',
  region: 'يجب أن يكون كل محتوى الصفحة داخل مناطق إرشادية',
  'role-img-alt': 'يجب أن يكون لعناصر [role="img"] نص بديل',
  'scope-attr-valid': 'يجب استخدام السمة scope بشكل صحيح',
  'scrollable-region-focusable': 'يجب أن تكون المنطقة القابلة للتمرير متاحة بلوحة المفاتيح',
  'select-name': 'يجب أن يكون لعنصر select اسم يمكن الوصول إليه',
  'server-side-image-map': 'يجب عدم استخدام خرائط الصور من جهة الخادم',
  'skip-link': 'يجب أن تكون وجهة رابط التخطّي موجودة وتقبل التركيز',
  'summary-name': 'يجب أن يكون لعناصر summary نص واضح',
  'svg-img-alt': 'يجب أن يكون لعناصر <svg> ذات الدور img نص بديل',
  tabindex: 'يجب ألا تكون قيمة tabindex للعناصر أكبر من صفر',
  'table-duplicate-name': 'يجب ألا يتطابق summary وcaption في الجدول',
  'table-fake-caption': 'يجب عدم استخدام خلايا البيانات أو الرؤوس كعنوان لجدول البيانات',
  'target-size': 'يجب أن يكون حجم كل هدف لمس 24px على الأقل أو أن تُترك حوله مساحة كافية',
  'td-has-header': 'يجب أن يكون لعناصر <td> غير الفارغة في الجداول الكبيرة رأس جدول مرتبط',
  'td-headers-attr': 'يجب ألا تشير خلايا الجدول التي تستخدم السمة headers إلا إلى خلايا في الجدول نفسه',
  'th-has-data-cells': 'يجب أن تشير رؤوس جدول البيانات إلى خلايا بيانات',
  'valid-lang': 'يجب أن تكون قيمة السمة lang صالحة',
  'video-caption': 'يجب أن يكون لعناصر <video> ترجمة نصية (captions)',
};

function axeTitle(ruleId: string): string | null {
  if (ruleId.startsWith('a11y-review-')) {
    const ar = AXE_AR[ruleId.slice('a11y-review-'.length)];
    return ar ? `بحاجة إلى مراجعة: ${ar}` : null;
  }
  if (ruleId.startsWith('a11y-')) return AXE_AR[ruleId.slice('a11y-'.length)] ?? null;
  return null;
}

/** The Arabic title for a finding, or null when there is none (unknown rule, or a title whose
 *  shape no longer matches the rule's entry). Handles the " (N pages)" suffix added when one
 *  issue is grouped across pages, and the "Intermittent: " prefix of a re-checked resource. */
export function arabicTitle(ruleId: string | undefined, title: string): string | null {
  if (!ruleId) return null;
  let core = title;
  let pages = '';
  const grouped = / \((\d+) pages\)$/.exec(core);
  if (grouped) {
    core = core.slice(0, grouped.index);
    pages = ` (${counted(grouped[1] ?? '', 'صفحات', 'صفحة')})`;
  }
  let intermittent = '';
  if (core.startsWith('Intermittent: ')) {
    core = core.slice('Intermittent: '.length);
    intermittent = 'متقطّع: ';
  }

  const entries = BY_RULE.get(ruleId);
  let ar: string | null = null;
  if (entries) {
    for (const e of entries) {
      const m = e.re.exec(core);
      if (m) {
        ar = e.ar(...m.slice(1).map((g) => g ?? '')) || null;
        break;
      }
    }
  } else {
    ar = axeTitle(ruleId);
  }
  return ar === null ? null : `${intermittent}${ar}${pages}`;
}

// One-line generic fix hint per rule (core report). Detailed platform guides are the add-on.

const HINTS: Record<string, string> = {
  'flow-failed': 'Open the start page and walk the steps: the element or text the flow expects is gone or changed. Fix the page — or, if the change was intended, record the flow again.',
  'seo-title-missing': 'Add a unique, descriptive <title> to the page <head>.',
  'seo-meta-description-missing': 'Add a <meta name="description"> summarising the page (~150 characters).',
  'seo-h1-missing': 'Give the page exactly one <h1> describing its main topic.',
  'seo-h1-multiple': 'Keep one <h1> per page; demote the others to <h2>.',
  'seo-og-missing': 'Add og:title, og:description and og:image so shared links show a preview card.',
  'rtl-dir-missing': 'Add dir="rtl" to <html> on Arabic pages.',
  'bidi-unisolated-run': 'Wrap Latin/number runs inside Arabic text in <bdi> or a span with dir="ltr".',
  'content-placeholder': 'Replace placeholder text with real content before launch.',
  'input-keyboard': 'Set inputmode="numeric" (or type="tel") on phone/number fields.',
  'input-no-label': 'Associate a visible <label> (or aria-label) with the field.',
  'input-email-not-typed': 'Use type="email" on email fields.',
  'form-no-submit': 'Add a real submit button inside the form.',
  'sec-insecure-form-action': 'Point the form action at an https:// URL.',
  'sec-hsts-missing': 'Send Strict-Transport-Security: max-age=31536000; includeSubDomains.',
  'sec-csp-missing': 'Add a Content-Security-Policy header (start in report-only mode).',
  'sec-nosniff-missing': 'Send X-Content-Type-Options: nosniff.',
  'sec-clickjacking': "Send X-Frame-Options: DENY or CSP frame-ancestors 'self'.",
  'sec-cookie-httponly': 'Set the HttpOnly flag on session cookies.',
  'sec-cookie-secure': 'Set the Secure flag on session cookies.',
  'sec-mixed-content': 'Load every resource over https (update hard-coded http:// URLs).',
  'golive-noindex': 'Remove noindex (meta robots / X-Robots-Tag) from the production site.',
  'seo-noindex-page': 'If this page should appear in Google, remove its noindex (meta robots / X-Robots-Tag); otherwise mark it as intended.',
  'golive-robots-disallow-all': 'robots.txt blocks the whole site — remove "Disallow: /" on production.',
  'golive-staging-text': 'Remove staging/test/debug wording from production pages.',
  'golive-no-sitemap': 'Publish /sitemap.xml and reference it from robots.txt.',
  'golive-soft-404': 'Return HTTP 404 for unknown URLs (not 200) and show a helpful 404 page.',
  'golive-no-https-redirect': 'Redirect every http:// request to https:// (301).',
  'golive-not-https': "Serve the whole site over https with a valid certificate (free via Let's Encrypt).",
  'golive-ssl-expiring': 'Renew the TLS certificate (enable auto-renewal).',
  'golive-ssl-expired': 'The TLS certificate has expired — renew it now.',
  'golive-ssl-invalid': 'Fix the TLS certificate (it does not validate for this hostname).',
  'golive-no-favicon': 'Add a favicon (link rel="icon") so tabs and bookmarks show your logo.',
  'responsive-no-viewport-meta': 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.',
  'responsive-overflow': 'Find the element wider than the screen (fixed widths, wide tables/images) and make it fluid.',
  'link-broken-internal': 'Fix or remove the link, or redirect the old URL (301).',
  'link-broken-external': 'Update or remove the dead external link.',
  'page-error-status': 'This page returns an error status — fix the page or remove links to it.',
  'js-uncaught-error': 'Fix the script error shown in the browser console.',
  'browser-page-fails': 'Open the page in that browser (Safari: an iPhone, or Safari Technology Preview on a Mac; Firefox) and fix what stops it loading — often a script or CSS feature that browser does not support, or a server that answers that browser differently.',
  'net-4xx': 'A resource the page loads is missing — fix the URL or remove the reference.',
  'net-5xx': 'A request the page makes fails on the server — check server logs.',
  'ui-dead-click': 'Wire the control to an action, or remove it / make it look non-interactive.',
  'perf-lcp-poor': 'Optimise the largest image/text block: compress images, preload it, cut render-blocking CSS/JS.',
  'perf-lcp-needs-improvement': 'Compress and preload the hero image; defer non-critical scripts.',
  'perf-cls-poor': 'Reserve space for images/ads/embeds (width/height or aspect-ratio) to stop layout jumps.',
  'perf-cls-needs-improvement': 'Set width/height on images and embeds to reduce layout shift.',
  'perf-ttfb-slow': 'Speed up the server response (caching, CDN, slow queries).',
  'perf-page-heavy': 'Reduce page weight: compress images (WebP/AVIF), remove unused JS/CSS.',
  'perf-many-requests': 'Bundle/inline small assets and drop unused third-party scripts.',
  'compromise-cryptominer': 'Remove the miner script now, then find how it got in (CMS plugins, credentials).',
  'compromise-hidden-spam-links': 'Remove the injected links now, then audit the CMS/theme for the infection.',
};

export function fixHintFor(ruleId: string): string {
  if (HINTS[ruleId]) return HINTS[ruleId]!;
  if (ruleId.startsWith('a11y-review-')) return 'Check this by hand — the automated test could not decide.';
  if (ruleId.startsWith('a11y-')) return 'Fix per the WCAG rule linked in the finding detail.';
  return 'See the finding detail.';
}

// The same hints in Arabic, one per English hint above.
const HINTS_AR: Record<string, string> = {
  'flow-failed': 'افتح صفحة البداية وامشِ على الخطوات: العنصر أو النص الذي يتوقّعه المسار اختفى أو تغيّر. أصلح الصفحة — أو سجّل المسار من جديد إن كان التغيير مقصوداً.',
  'seo-title-missing': 'أضف وسم <title> فريداً يصف الصفحة داخل <head>.',
  'seo-meta-description-missing': 'أضف <meta name="description"> يلخّص الصفحة (نحو 150 حرفاً).',
  'seo-h1-missing': 'ضع في الصفحة عنوان <h1> واحداً يصف موضوعها الرئيسي.',
  'seo-h1-multiple': 'أبقِ عنوان <h1> واحداً في كل صفحة، وحوّل البقية إلى <h2>.',
  'seo-og-missing': 'أضف og:title وog:description وog:image لتظهر بطاقة معاينة عند مشاركة الروابط.',
  'rtl-dir-missing': 'أضف dir="rtl" إلى <html> في الصفحات العربية.',
  'bidi-unisolated-run': 'ضع النصوص اللاتينية والأرقام داخل النص العربي في <bdi> أو في span مع dir="ltr".',
  'content-placeholder': 'استبدل النص المؤقت بمحتوى حقيقي قبل الإطلاق.',
  'input-keyboard': 'اضبط inputmode="numeric" (أو type="tel") على حقول الهاتف والأرقام.',
  'input-no-label': 'اربط بالحقل تسمية <label> ظاهرة (أو aria-label).',
  'input-email-not-typed': 'استخدم type="email" في حقول البريد الإلكتروني.',
  'form-no-submit': 'أضف زر إرسال حقيقياً داخل النموذج.',
  'sec-insecure-form-action': 'اجعل action النموذج يشير إلى عنوان https://.',
  'sec-hsts-missing': 'أرسل الترويسة Strict-Transport-Security: max-age=31536000; includeSubDomains.',
  'sec-csp-missing': 'أضف ترويسة Content-Security-Policy (ابدأ بوضع report-only).',
  'sec-nosniff-missing': 'أرسل الترويسة X-Content-Type-Options: nosniff.',
  'sec-clickjacking': "أرسل X-Frame-Options: DENY أو CSP frame-ancestors 'self'.",
  'sec-cookie-httponly': 'فعّل خاصية HttpOnly على ملفات تعريف ارتباط الجلسة.',
  'sec-cookie-secure': 'فعّل خاصية Secure على ملفات تعريف ارتباط الجلسة.',
  'sec-mixed-content': 'حمّل كل الموارد عبر https (حدّث عناوين http:// المكتوبة مباشرة في الكود).',
  'golive-noindex': 'أزل noindex (meta robots أو X-Robots-Tag) من الموقع المنشور.',
  'seo-noindex-page': 'إن كانت هذه الصفحة يجب أن تظهر في جوجل فأزل منها noindex (meta robots أو X-Robots-Tag)؛ وإلا فعلّمها كمقصودة.',
  'golive-robots-disallow-all': 'ملف robots.txt يحجب الموقع كله — أزل "Disallow: /" من الموقع المنشور.',
  'golive-staging-text': 'أزل عبارات staging وtest وdebug من صفحات الموقع المنشور.',
  'golive-no-sitemap': 'انشر /sitemap.xml وأشر إليه من robots.txt.',
  'golive-soft-404': 'أرجع HTTP 404 (لا 200) للعناوين غير الموجودة، واعرض صفحة 404 مفيدة.',
  'golive-no-https-redirect': 'حوّل كل طلب http:// إلى https:// (301).',
  'golive-not-https': "قدّم الموقع كله عبر https بشهادة صالحة (مجاناً عبر Let's Encrypt).",
  'golive-ssl-expiring': 'جدّد شهادة TLS (وفعّل التجديد التلقائي).',
  'golive-ssl-expired': 'انتهت صلاحية شهادة TLS — جدّدها الآن.',
  'golive-ssl-invalid': 'أصلح شهادة TLS (فهي غير صالحة لاسم النطاق هذا).',
  'golive-no-favicon': 'أضف أيقونة للموقع (link rel="icon") ليظهر شعارك في التبويبات والمفضّلة.',
  'responsive-no-viewport-meta': 'أضف <meta name="viewport" content="width=device-width, initial-scale=1">.',
  'responsive-overflow': 'ابحث عن العنصر الأعرض من الشاشة (عرض ثابت، جداول أو صور عريضة) واجعله مرناً.',
  'link-broken-internal': 'أصلح الرابط أو احذفه، أو حوّل العنوان القديم (301).',
  'link-broken-external': 'حدّث الرابط الخارجي المعطّل أو احذفه.',
  'page-error-status': 'هذه الصفحة تُرجع حالة خطأ — أصلحها أو احذف الروابط المؤدية إليها.',
  'js-uncaught-error': 'أصلح خطأ السكربت الظاهر في وحدة تحكم المتصفح (console).',
  'browser-page-fails':
    'افتح الصفحة في ذلك المتصفح (Safari: على iPhone، أو Safari Technology Preview على Mac؛ Firefox) وأصلح ما يمنع تحميلها — غالباً ميزة سكربت أو CSS لا يدعمها ذلك المتصفح، أو خادم يستجيب له بشكل مختلف.',
  'net-4xx': 'مورد تحمّله الصفحة غير موجود — أصلح العنوان أو احذف الإشارة إليه.',
  'net-5xx': 'طلب ترسله الصفحة يفشل على الخادم — راجع سجلات الخادم.',
  'ui-dead-click': 'اربط العنصر بإجراء، أو احذفه، أو اجعله يبدو غير قابل للنقر.',
  'perf-lcp-poor': 'حسّن أكبر صورة أو كتلة نص: اضغط الصور، وحمّلها مسبقاً (preload)، وقلّل CSS وJS اللذين يؤخّران العرض.',
  'perf-lcp-needs-improvement': 'اضغط الصورة الرئيسية وحمّلها مسبقاً (preload)، وأجّل السكربتات غير الضرورية.',
  'perf-cls-poor': 'احجز مساحة للصور والإعلانات والعناصر المضمّنة (width/height أو aspect-ratio) لمنع قفز التخطيط.',
  'perf-cls-needs-improvement': 'اضبط width/height على الصور والعناصر المضمّنة لتقليل إزاحة التخطيط.',
  'perf-ttfb-slow': 'سرّع استجابة الخادم (التخزين المؤقت، CDN، الاستعلامات البطيئة).',
  'perf-page-heavy': 'خفّف وزن الصفحة: اضغط الصور (WebP/AVIF) واحذف JS وCSS غير المستخدمة.',
  'perf-many-requests': 'اجمع الملفات الصغيرة أو ضمّنها في الصفحة، واحذف السكربتات الخارجية غير المستخدمة.',
  'compromise-cryptominer': 'احذف سكربت التعدين الآن، ثم اكتشف كيف دخل (إضافات نظام إدارة المحتوى، بيانات الدخول).',
  'compromise-hidden-spam-links': 'احذف الروابط المحقونة الآن، ثم افحص نظام إدارة المحتوى والقالب بحثاً عن الإصابة.',
};

/** The Arabic fix hint, with the same fallbacks as fixHintFor; null when there is no rule id. */
export function fixHintArFor(ruleId: string | undefined): string | null {
  if (!ruleId) return null;
  const hint = HINTS_AR[ruleId];
  if (hint) return hint;
  if (ruleId.startsWith('a11y-review-')) return 'تحقّق من ذلك يدوياً — لم يستطع الفحص الآلي الحسم.';
  if (ruleId.startsWith('a11y-')) return 'أصلحه وفق قاعدة WCAG المرتبطة في تفاصيل الملاحظة.';
  return 'راجع تفاصيل الملاحظة.';
}

// "Why this might NOT be a bug" — an honest counter-argument shown with every finding
// (idea from Testers.ai; we keep it deterministic, per rule, so it can't hallucinate).

import { contextName, type ReviewReason } from './lessons.js';

export interface Doubt {
  en: string;
  ar: string;
}

const DOUBTS: Array<[RegExp, Doubt]> = [
  [
    /^form-valid-refused$/,
    {
      en: "A form may take only a local phone number, and Proov enters a reserved fictional one: save the site's own test number under Access and scan again.",
      ar: 'قد لا يقبل النموذج إلا رقم هاتف محلياً، بينما يُدخل Proov رقماً وهمياً محجوزاً: احفظ رقم الاختبار الخاص بالموقع في إعدادات الوصول وأعد الفحص.',
    },
  ],
  [
    /^sec-(hsts|csp|nosniff|clickjacking)/,
    {
      en: 'A CDN or proxy in front of the site may add this header on some paths only; check the live response headers of your main pages.',
      ar: 'قد تضيف شبكة CDN أو وسيط أمام الموقع هذه الترويسة لبعض المسارات فقط؛ افحص ترويسات صفحاتك الرئيسية.',
    },
  ],
  [/^sec-cookie-/, { en: 'If this cookie never carries a session or personal data, the risk is low.', ar: 'إن لم يحمل ملف تعريف الارتباط جلسة أو بيانات شخصية فالخطر منخفض.' }],
  [
    /^perf-/,
    {
      en: 'Lab numbers from one run on our machine; real visitors can be faster or slower. Re-test before treating it as a regression.',
      ar: 'أرقام مختبرية من تشغيل واحد على أجهزتنا؛ قد يكون الزوار الحقيقيون أسرع أو أبطأ. أعد الفحص قبل اعتباره تراجعاً.',
    },
  ],
  [
    /^responsive-overflow$/,
    {
      en: 'Intentional horizontal scrollers (carousels, tables) are fine if they scroll inside their own box, not the whole page.',
      ar: 'العناصر المتمررة أفقياً عن قصد (السلايدر والجداول) مقبولة إن تمررت داخل إطارها لا الصفحة كلها.',
    },
  ],
  [
    /^ui-dead-click$/,
    {
      en: 'Some controls act silently (copy to clipboard, analytics-only buttons). If it is meant to do nothing visible, give it a visible confirmation.',
      ar: 'بعض العناصر تعمل بصمت (نسخ، أزرار تحليلات). إن كان مقصوداً فأضف تأكيداً مرئياً للمستخدم.',
    },
  ],
  [
    /^engine-controls-missing$/,
    {
      en: 'Some sites show Safari (as an iPhone) or Firefox a different page on purpose — a mobile menu, an app banner; compare the two screenshots.',
      ar: 'بعض المواقع تعرض لـ Safari (كآيفون) أو Firefox صفحة مختلفة عن قصد — قائمة جوال أو شريط تطبيق؛ قارن لقطتي الشاشة.',
    },
  ],
  [
    /^layout-text-overlap$/,
    { en: 'Some designs layer text on purpose (a caption over a heading); if both stay readable, it is a choice.', ar: 'بعض التصاميم تضع نصاً فوق نص عن قصد (تعليق فوق عنوان)؛ إن بقي الاثنان مقروءين فهو اختيار.' },
  ],
  [
    /^ui-stuck-loading$/,
    { en: 'Some pages keep a small busy indicator for live data on purpose; if the content around it is shown, it may be fine.', ar: 'بعض الصفحات تُبقي مؤشراً صغيراً للبيانات الحية عن قصد؛ إن ظهر المحتوى حوله فقد يكون ذلك مقبولاً.' },
  ],
  [
    /^ui-back-button-trapped$/,
    { en: 'A page that opens on a tab or a step of its own may add one entry on purpose; Back should still leave it in one press.', ar: 'الصفحة التي تفتح على تبويب أو خطوة خاصة بها قد تضيف إدخالاً عن قصد؛ ومع ذلك يجب أن يغادرها زر الرجوع بضغطة واحدة.' },
  ],
  [
    /^engine-looks-different$/,
    { en: 'Two pictures also differ for good reasons: a slider at another slide, a banner or an image that came later. Look at the marked part side by side.', ar: 'تختلف صورتان أيضاً لأسباب مقبولة: شريط عرض عند شريحة أخرى، أو شريط إعلان أو صورة ظهرت لاحقاً. انظر إلى الجزء المُبرز جنباً إلى جنب.' },
  ],
  [
    /^media-autoplay-not-muted$/,
    { en: 'A video with no sound track may still start in Safari; muted makes sure it starts in every browser.', ar: 'الفيديو الذي لا يحتوي على مسار صوتي قد يبدأ في Safari؛ لكن muted تضمن بدءه في كل المتصفحات.' },
  ],
  [
    /^time-shown-in-utc$/,
    {
      en: 'A site that shows every time in its own time zone shows them this way when that zone is UTC; then say so next to the times.',
      ar: 'الموقع الذي يعرض كل الأوقات بتوقيته الخاص يعرضها هكذا إن كان توقيته UTC؛ عندها اذكر ذلك بجانب الأوقات.',
    },
  ],
  [
    /^mobile-nav-missing$/,
    { en: 'Proov looks for a menu button by its name, its aria attributes or a ☰ icon; a custom button without any of them may still be there.', ar: 'يبحث Proov عن زر القائمة باسمه أو خصائص aria أو رمز ☰؛ وقد يوجد زر مخصص بلا أيٍّ منها.' },
  ],
  [
    /^mobile-keyboard-hides-(field|submit)$/,
    {
      en: 'iPhones and recent Chrome lay the keyboard over the page instead of making it shorter; this shows on Samsung Internet, in-app browsers and pages that ask the browser to resize.',
      ar: 'أجهزة iPhone وإصدارات Chrome الحديثة تضع لوحة المفاتيح فوق الصفحة بدل تقصيرها؛ يظهر هذا في Samsung Internet والمتصفحات داخل التطبيقات والصفحات التي تطلب من المتصفح تغيير مقاسها.',
    },
  ],
  [
    /^mobile-flow-fails$/,
    { en: 'The flow was recorded on a computer; a phone may reach the same step another way (through the menu). If so, record it on a phone too.', ar: 'سُجِّل المسار على كمبيوتر؛ وقد يصل الهاتف إلى الخطوة نفسها بطريقة أخرى (عبر القائمة). إن كان كذلك فسجّله على هاتف أيضاً.' },
  ],
  [
    /^mobile-carousel-(no-swipe|stuck)$/,
    { en: 'A slider that shows one item at a time on purpose and moves only with its arrows is a choice; most phone visitors expect to swipe.', ar: 'شريط العرض الذي يُظهر عنصراً واحداً عن قصد ويتحرك بأسهمه فقط هو اختيار تصميمي؛ لكن معظم زوار الهاتف يتوقعون السحب.' },
  ],
  [
    /^ui-page-wont-scroll$/,
    { en: 'A full-screen app that scrolls inside its own panels does not scroll the page itself; check the panels scroll.', ar: 'التطبيق الذي يملأ الشاشة ويتمرّر داخل لوحاته لا يُمرّر الصفحة نفسها؛ تأكّد أن اللوحات تتمرّر.' },
  ],
  [
    /^form-saved-not-found$/,
    {
      en: 'A site that saves in the background may show the entry later than Proov looked (it looked twice, a few seconds apart).',
      ar: 'الموقع الذي يحفظ في الخلفية قد يعرض الإدخال بعد أن نظر Proov (نظر مرتين بفارق ثوانٍ).',
    },
  ],
  [
    /^list-search-(misses-row|does-nothing)$/,
    {
      en: 'Some search boxes look at one field only (a name, a code) even when the row shows more; if so, say what it searches in its placeholder.',
      ar: 'بعض مربعات البحث تبحث في حقل واحد فقط (اسم أو رمز) وإن عرض الصف أكثر؛ إن كان كذلك فاذكر ما يبحث فيه داخل النص الإرشادي للمربع.',
    },
  ],
  [
    /^ui-error-after-click$/,
    {
      en: 'The account Proov signed in with may lack a permission the action needs, or the test data may be incomplete; an error a real user can reach is still worth a clear message.',
      ar: 'قد ينقص الحسابَ الذي دخل به Proov صلاحيةٌ يحتاجها الإجراء، أو قد تكون بيانات الاختبار ناقصة؛ ومع ذلك فالخطأ الذي يصل إليه مستخدم حقيقي يستحق رسالة واضحة.',
    },
  ],
  [/^content-placeholder$/, { en: 'The match may be intended text (e.g. the word "null" in a sentence).', ar: 'قد يكون النص مقصوداً (مثل كلمة "null" ضمن جملة).' }],
  [/^link-broken-external$/, { en: 'The external site may block bots; open the link in a browser to confirm.', ar: 'قد يحجب الموقع الخارجي البوتات؛ افتح الرابط في متصفح للتأكد.' }],
  [
    /^link-broken-internal$/,
    { en: 'If the page was removed on purpose, update the links pointing to it or redirect it.', ar: 'إن حُذفت الصفحة عن قصد فحدّث الروابط التي تشير إليها أو حوّلها.' },
  ],
  [/^golive-no-sitemap$/, { en: 'Small sites rank fine without a sitemap; it mainly helps large sites.', ar: 'المواقع الصغيرة تُفهرس جيداً بدون خريطة موقع؛ تفيد المواقع الكبيرة أكثر.' }],
  [
    /^golive-soft-404$/,
    {
      en: 'Some single-page apps return 200 for every route by design; serving a real 404 status is still better for search engines.',
      ar: 'بعض التطبيقات أحادية الصفحة تعيد 200 لكل مسار بالتصميم؛ لكن إرجاع 404 حقيقي أفضل لمحركات البحث.',
    },
  ],
  [/^seo-og-missing$/, { en: 'Only matters if people share this page on WhatsApp or social media.', ar: 'يهم فقط إن كان الناس يشاركون هذه الصفحة على واتساب أو التواصل الاجتماعي.' }],
  [
    /^seo-meta-description-missing$/,
    { en: 'Search engines can write a snippet themselves, but you lose control of it.', ar: 'تستطيع محركات البحث كتابة وصف بنفسها، لكنك تفقد التحكم به.' },
  ],
  [/^a11y-review-/, { en: 'The automated test could not decide — a person should check it.', ar: 'لم يستطع الفحص الآلي الحسم — يجب أن يتحقق منه شخص.' }],
  [
    /^a11y-contrast-non-latin$/,
    { en: 'Text over images or with a text shadow can read better than the formula suggests.', ar: 'النص فوق الصور أو مع ظل قد يكون أوضح مما تشير إليه المعادلة.' },
  ],
  [
    /^a11y-/,
    {
      en: 'Automated accessibility tests catch about half of real issues and can misjudge custom widgets; confirm with a keyboard or screen reader.',
      ar: 'الفحوص الآلية لإمكانية الوصول تلتقط نحو نصف المشاكل وقد تخطئ في العناصر المخصصة؛ تأكد بلوحة المفاتيح أو قارئ الشاشة.',
    },
  ],
  [
    /^bidi-unisolated-run$/,
    {
      en: 'It may look right in some browsers by luck; isolating the run makes it right everywhere.',
      ar: 'قد يظهر صحيحاً في بعض المتصفحات بالصدفة؛ عزل النص يجعله صحيحاً في كل مكان.',
    },
  ],
  [
    /^rtl-dir-missing$/,
    {
      en: 'If direction is set on a wrapper instead of <html>, the layout may look right — but screen readers still read it wrong.',
      ar: 'إن ضُبط الاتجاه على عنصر داخلي بدل <html> فقد يبدو التخطيط صحيحاً، لكن قارئات الشاشة تقرؤه خطأ.',
    },
  ],
  [/^input-/, { en: 'Desktop users are not affected; this mainly hurts phone users.', ar: 'لا يتأثر مستخدمو الحاسوب؛ يضر بشكل أساسي مستخدمي الجوال.' }],
  [
    /^golive-noindex$/,
    { en: 'Only correct if the whole site is meant to stay out of search results (for example a private beta).', ar: 'صحيح فقط إن كان الموقع كله يجب أن يبقى خارج نتائج البحث (مثل نسخة تجريبية خاصة).' },
  ],
  [
    /^seo-noindex-page$/,
    {
      en: 'Many sites hide pages like campaign landing pages or legal pages on purpose; if so, mark it as intended.',
      ar: 'كثير من المواقع تخفي صفحات الحملات أو الصفحات القانونية عن قصد؛ إن كان كذلك فعلّمها كمقصودة.',
    },
  ],
  [
    /^js-uncaught-error$/,
    {
      en: 'Errors from browser extensions or third-party widgets can appear here; check whether your own code throws it.',
      ar: 'قد تظهر هنا أخطاء من إضافات المتصفح أو أدوات خارجية؛ تحقق إن كان مصدرها كودك.',
    },
  ],
  [
    /^browser-page-fails$/,
    {
      en: "Proov uses the browser engines Playwright ships, not a real iPhone or Mac; a page can also fail when the server or a firewall treats that engine differently. Check it on a real device before fixing.",
      ar: 'يستخدم Proov محركات المتصفح المرفقة مع Playwright وليس جهاز iPhone أو Mac حقيقياً؛ وقد تفشل الصفحة أيضاً إن عامل الخادم أو جدار الحماية هذا المحرك بشكل مختلف. تحقق منها على جهاز حقيقي قبل الإصلاح.',
    },
  ],
  [/^net-4xx$/, { en: 'A tracker or ad-blocker-sensitive resource may fail only for bots.', ar: 'قد يفشل مورد تتبّع أو إعلانات مع البوتات فقط.' }],
];

const FALLBACK: Doubt = {
  en: 'Reproduced by Proov in a fresh browser. If your team believes it is intended, mark it "Not a bug" and Proov learns from it.',
  ar: 'أعاد Proov إنتاجه في متصفح جديد. إن رأى فريقك أنه مقصود فعلّمه "ليس خطأ" وسيتعلّم Proov من ذلك.',
};

/** For a finding Proov did not prove: the fallback would say it was reproduced. */
const NOT_PROVEN: Doubt = {
  en: 'Proov saw this once, or with a check that can be wrong — it is not proven. Look at it before you fix it, and mark it "Not a bug" if it is intended.',
  ar: 'رصد Proov هذا مرة واحدة، أو بفحص قد يخطئ — فهو غير مُثبَت. انظر فيه قبل إصلاحه، وعلّمه "ليس خطأ" إن كان مقصوداً.',
};

/** The honest counter-argument for a finding; `type` is the finding's type (bug, needs-review…).
 *  A finding a "not a bug here" lesson moved to review says so first, with the counts. */
export function doubtFor(ruleId: string, type?: string, reason?: ReviewReason | null): Doubt {
  if (reason?.kind === 'rejected-here') {
    const where = contextName(reason.context);
    return {
      en: `On ${where.en}, people marked this check "Not a bug" ${reason.rejected} times (confirmed ${reason.approved}), so Proov shows it here for review, not as a bug. Look at it before you fix it.`,
      ar: `على ${where.ar}، علّم الناس هذا الفحص "ليس خطأ" ${reason.rejected} مرة (وأكّدوه ${reason.approved})، لذلك يعرضه Proov هنا للمراجعة لا كخطأ. انظر فيه قبل إصلاحه.`,
    };
  }
  for (const [re, d] of DOUBTS) if (re.test(ruleId)) return d;
  return type === 'needs-review' ? NOT_PROVEN : FALLBACK;
}

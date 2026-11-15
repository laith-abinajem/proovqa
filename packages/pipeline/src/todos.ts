// "What we need from you" — every gap in coverage that the customer can close, as a to-do.
// Derived from the stored scan (checklist, coverage, profile), so old scans get it too.
import type { HeldWrites } from './scout.js';

export interface CustomerTodo {
  key: string;
  en: string;
  ar: string;
}

interface TodoInput {
  checklist: { key: string; state: string }[];
  coverage: Record<string, unknown>;
  profile: { signals?: { hasLoginForm?: boolean; hasSignup?: boolean; hasCart?: boolean; paymentProviders?: string[] } } | null;
  isFile: boolean;
}

export function customerTodos({ checklist, coverage, profile, isFile }: TodoInput): CustomerTodo[] {
  const out: CustomerTodo[] = [];
  const s = profile?.signals ?? {};
  const flowsUntested = checklist.find((c) => c.key === 'business-flows')?.state === 'not-testable';
  const paymentsUntested = checklist.find((c) => c.key === 'payments')?.state === 'not-testable';

  if (!isFile && coverage['verified'] === false) {
    out.push({
      key: 'verify-domain',
      en: 'Verify you own the domain (meta tag, file or DNS record — 2 minutes) to unlock click-through tests and full security details.',
      ar: 'أثبت ملكيتك للنطاق (وسم meta أو ملف أو سجل DNS — دقيقتان) لتفعيل اختبار النقر على العناصر وتفاصيل الأمان الكاملة.',
    });
  }
  const logins = (coverage['logins'] as { role: string; ok: boolean; message: string }[] | undefined) ?? [];
  for (const l of logins.filter((x) => !x.ok)) {
    out.push({
      key: `fix-login:${l.role}`,
      en: `Proov could not log in as "${l.role}": ${l.message} Fix the test login in Sites → Logins, then scan again.`,
      ar: `لم يتمكن Proov من تسجيل الدخول بحساب "${l.role}". راجع بيانات الدخول التجريبية في المواقع ← تسجيلات الدخول ثم أعد الفحص.`,
    });
  }
  // Saved logins that could not be used (site not verified, no vault key) are explained in
  // "not covered" and by the verify-domain to-do; asking to add one again would be wrong.
  const savedButUnused = ((coverage['notCovered'] as string[] | undefined) ?? []).some((n) => /test logins? —/.test(n));
  if (!logins.length && !savedButUnused && (s.hasLoginForm || (flowsUntested && s.hasSignup))) {
    out.push({
      key: 'test-account',
      en: 'Add a test login for Proov (Sites → Logins) so the pages behind sign-in are tested too.',
      ar: 'أضف حساب دخول تجريبياً لـ Proov (المواقع ← تسجيلات الدخول) حتى نختبر الصفحات التي تتطلب تسجيل الدخول أيضاً.',
    });
  }
  if (paymentsUntested || (flowsUntested && (s.hasCart || (s.paymentProviders?.length ?? 0) > 0))) {
    out.push({
      key: 'staging-payments',
      en: 'Share a staging (test) copy of the site with test-mode payments so checkout can be tested without real charges.',
      ar: 'شارك نسخة تجريبية من الموقع بوضع الدفع التجريبي حتى نختبر الدفع دون عمليات حقيقية.',
    });
  }
  if (typeof coverage['tooLittleTested'] === 'string') {
    out.push({
      key: 'test-more',
      en: `${coverage['tooLittleTested']} The other to-dos here say what would let Proov test more.`,
      ar: 'لم يتمكن Proov من إجراء إلا عدد قليل من الفحوص التي تناسب هذا الموقع، وهو أقل من أن يعطي درجة عادلة؛ وتبيّن قائمة الفحص ما لم يُختبر وسببه، وتقول المهام الأخرى هنا ما يتيح لـ Proov أن يختبر أكثر.',
    });
  }
  if (typeof coverage['appNotReached'] === 'string') {
    out.push({
      key: 'reach-the-app',
      en: `${coverage['appNotReached']} If it needs choosing a workspace or branch, name it under Sites → Logins → "After signing in, choose", then scan again.`,
      ar: 'لم يصل Proov إلى التطبيق نفسه خلف تسجيل الدخول، لذلك لا توجد درجة. إذا كان يحتاج إلى اختيار مساحة عمل أو فرع، فاكتب اسمه في المواقع ← تسجيلات الدخول ← «بعد تسجيل الدخول، اختر» ثم أعد الفحص.',
    });
  }
  const named = coverage['placeNamed'] as { role: string } | undefined;
  const held = named && named.role === (coverage['heldWrites'] as HeldWrites | undefined)?.role ? undefined : (coverage['heldWrites'] as HeldWrites | undefined);
  if (held?.why === 'unconfirmed') {
    out.push({
      key: 'name-the-workspace',
      en: `Proov could not confirm that "${held.role}" was in "${held.chose}", the place you named, so it sent no test data. If the app opens that place by itself after signing in, clear the name under Sites → Logins → "After signing in, choose"; if it asks, check the name is written as the page shows it.`,
      ar: `لم يتمكن Proov من التأكد من أن الحساب "${held.role}" كان داخل "${held.chose}" الذي حددته، لذلك لم يرسل بيانات اختبار. إذا كان التطبيق يفتحه تلقائيًا بعد تسجيل الدخول، فامسح الاسم في المواقع ← تسجيلات الدخول ← «بعد تسجيل الدخول، اختر»؛ وإن كان يسأل، فتأكد من كتابة الاسم كما تعرضه الصفحة.`,
    });
  } else if (held?.why === 'self-chosen') {
    out.push({
      key: 'name-the-workspace',
      en: `Proov chose "${held.chose}" by itself to test as "${held.role}", and sent no test data there. To let it test forms there, name it under Sites → Logins → "After signing in, choose".`,
      ar: `اختار Proov "${held.chose}" بنفسه لاختباره بحساب "${held.role}" ولم يرسل إليه بيانات اختبار. للسماح باختبار النماذج هناك، اكتب اسمه في المواقع ← تسجيلات الدخول ← «بعد تسجيل الدخول، اختر».`,
    });
  }
  const notCovered = (coverage['notCovered'] as string[] | undefined) ?? [];
  if (notCovered.some((n) => n.includes('page cap'))) {
    out.push({
      key: 'more-pages',
      en: 'Run a Deep scan (higher page limit) to test the pages this scan did not reach.',
      ar: 'شغّل فحصاً عميقاً (حد صفحات أعلى) لاختبار الصفحات التي لم يصلها هذا الفحص.',
    });
  }
  if (notCovered.some((n) => n.includes('robots.txt'))) {
    out.push({
      key: 'robots-allow',
      en: 'robots.txt blocks some pages from bots. Allow ProovBot (see proovqa.com/bot) if you want them tested.',
      ar: 'ملف robots.txt يمنع البوتات من بعض الصفحات. اسمح لـ ProovBot (انظر proovqa.com/bot) إن أردت فحصها.',
    });
  }
  if (notCovered.some((n) => n.startsWith('Some checks could not run') || n.includes('per-page time limit'))) {
    out.push({
      key: 'rerun',
      en: 'Some checks could not finish on a few pages. Re-run the scan; if it repeats, the pages may be too slow for visitors too.',
      ar: 'بعض الفحوص لم تكتمل في عدد من الصفحات. أعد الفحص؛ وإن تكرر فقد تكون الصفحات بطيئة على الزوار أيضاً.',
    });
  }
  return out;
}

// "What we need from you" — every gap in coverage that the customer can close, as a to-do.
// Derived from the stored scan (checklist, coverage, profile), so old scans get it too.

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
  if (flowsUntested && (s.hasLoginForm || s.hasSignup)) {
    out.push({
      key: 'test-account',
      en: 'Create a test account for Proov so sign-in, sign-up and account pages can be tested end to end.',
      ar: 'أنشئ حساباً تجريبياً لـ Proov حتى نختبر تسجيل الدخول والتسجيل وصفحات الحساب من البداية للنهاية.',
    });
  }
  if (paymentsUntested || (flowsUntested && (s.hasCart || (s.paymentProviders?.length ?? 0) > 0))) {
    out.push({
      key: 'staging-payments',
      en: 'Share a staging (test) copy of the site with test-mode payments so checkout can be tested without real charges.',
      ar: 'شارك نسخة تجريبية من الموقع بوضع الدفع التجريبي حتى نختبر الدفع دون عمليات حقيقية.',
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

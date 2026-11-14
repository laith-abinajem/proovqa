// The checks a scan runs after its page pass, in the order they run: what a person watching a scan is
// told, and what the report says when one did not finish. One list, for the scanner and the dashboard.

export const SCAN_STEPS = [
  { key: 'safari', en: 'Safari', ar: 'سفاري' },
  { key: 'firefox', en: 'Firefox', ar: 'فايرفوكس' },
  { key: 'settings', en: 'Visitor settings', ar: 'إعدادات الزائر' },
  { key: 'times', en: 'Times shown', ar: 'الأوقات المعروضة' },
  { key: 'privacy', en: 'Consent and trackers', ar: 'الموافقة وأدوات التتبع' },
  { key: 'outage', en: 'Third-party outage', ar: 'تعطّل الخدمات الخارجية' },
  { key: 'touch', en: 'Phones, by touch', ar: 'الهواتف باللمس' },
  { key: 'understand', en: 'What the app is for', ar: 'ما الغرض من التطبيق' },
  { key: 'checks', en: "The change's checks", ar: 'فحوصات التغيير' },
  { key: 'journeys', en: 'Main journeys', ar: 'الرحلات الرئيسية' },
  { key: 'forms', en: 'Forms', ar: 'النماذج' },
  { key: 'flows', en: 'Recorded flows', ar: 'المسارات المسجّلة' },
  { key: 'amounts', en: 'Amounts across pages', ar: 'المبالغ بين الصفحات' },
  { key: 'api', en: 'API description', ar: 'وصف واجهة API' },
  { key: 'change-api', en: "The change's API calls", ar: 'استدعاءات API للتغيير' },
  { key: 'change-login', en: "The change's sign-in", ar: 'تسجيل الدخول للتغيير' },
  { key: 'many', en: 'Many users at once', ar: 'عدة مستخدمين معًا' },
  { key: 'phone-logins', en: 'Logging in on a phone', ar: 'تسجيل الدخول من الهاتف' },
  { key: 'places', en: 'Every organization', ar: 'كل المؤسسات' },
] as const;

export type ScanStepKey = (typeof SCAN_STEPS)[number]['key'];
export type ScanStepState = 'todo' | 'active' | 'done' | 'skipped';

export interface ScanStepView {
  key: ScanStepKey;
  state: ScanStepState;
  /** How long it took, once finished. */
  ms?: number;
  /** When it began, while it runs. */
  startedAt?: string;
  /** Why it was skipped. */
  note?: string;
}

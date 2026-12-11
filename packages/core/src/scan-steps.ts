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
  { key: 'ask', en: 'Questions for you', ar: 'أسئلة لك' },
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
  { key: 'answers', en: 'Your answers', ar: 'إجاباتك' },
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

/** A question Proov asks the person who started a scan, after its first round of journeys: what only
 *  they know and what would let it finish a journey it could not (packages/pipeline/src/questions.ts). */
export interface ScanQuestion {
  id: string;
  /** The question, in one plain sentence. */
  ask: string;
  /** What the answer lets Proov do. */
  why: string;
  /** Short answers to pick from; a typed answer is always allowed. */
  options: string[];
  /** The journeys it would let Proov finish, by their place in the scan's plan. */
  for: number[];
  /** "place": the organization to test in as this saved login; the answer is kept on the login. */
  kind?: 'place';
  role?: string;
  answer?: string;
  /** The person chose to let Proov go on without this answer. */
  skipped?: true;
  answeredAt?: string;
}

/** The longest answer kept. */
export const ANSWER_MAX = 300;

// Form testing (scan step 4c): every distinct form on the key pages — public and logged in —
// tested case by case like a QA engineer would:
//   1. Empty form                       → must be stopped, required fields marked
//   2. Only the required fields         → must be accepted (optional means optional)
//   3. Spaces only in required fields   → should be stopped
//   4. One wrong value at a time        → must be stopped (bad email, letters in a number, out of
//                                          range, too short, wrong pattern …) — from the input engine
//   5. Arabic, emoji and quotes         → must be accepted and survive the round trip
//   6. A complete, correct entry        → must be accepted, and the server must save it
//   7. The saved entries, read back      → shown as typed where the site shows them (read-back.ts)
// Without permission ("Submit forms with test data" off) nothing a form sends leaves the browser
// (to the site, a form service or anywhere else): Proov stops it there, which still shows
// whether the page itself let the data out.
// With permission, the correct entries go to the server, and up to two wrong entries the page
// let out are sent to see whether the server rejects them. Login, payment and account forms,
// forms with a CAPTCHA and delete / cancel actions are never submitted.

import { answerDialog, findForms, inPage, keyboardFindings, keyboardHides, OPENS_FORM, phoneTail, runFormCase, addRoute, watchErrors, type BrowserSession, type CaseOutcome, type FormField, type FormKind, type FormValues, type FoundForm, type HoldUntil } from '@proov/browser';
import { routePattern } from '@proov/crawler';
import type { DetectorCandidate } from '@proov/detectors';
import { arabicCaseName } from '@proov/report';
import { buildInputs } from '@proov/inputs';
import { isOnSite, labelRisk } from '@proov/safety';
import { entryNote, judgeReadBack, placesFor, stringsOf, tagForms, type Place, type Sent } from './read-back.js';

type BrowserContext = Awaited<ReturnType<BrowserSession['newContext']>>;
type Page = Awaited<ReturnType<BrowserContext['newPage']>>;

export interface FormCaseResult {
  name: string;
  /** What was entered, briefly ("Email: not-an-email"). */
  entered: string;
  expected: 'stopped' | 'accepted';
  result: 'ok' | 'bug' | 'review';
  /** What happened, in plain words. */
  detail: string;
  /** The entry reached the site's server. */
  sent: boolean;
  status?: number;
  /** How long the case took (fresh load, fill, submit, wait). */
  ms: number;
  /** A bug or doubtful case: the screen with what was entered (object-store key). */
  shotKey?: string;
}

/** A sentence in both languages: field names, values, addresses and error messages stay as they are. */
export interface Said {
  en: string;
  ar: string;
}

export interface FormReport {
  pageUrl: string;
  role?: string;
  kind: FormKind;
  submitLabel: string;
  /** Opened with this button first ("Add customer"), when the form lives in a dialog. */
  openedWith?: string;
  fields: { label: string; type: string; required: boolean }[];
  tested: boolean;
  /** Why it was not tested, why nothing was sent, what was read back — and the same in Arabic. */
  note?: string;
  noteAr?: string;
  cases: FormCaseResult[];
  /** Screenshot after the correct entry (object-store key). */
  shotKey?: string;
  /** Entries that reached the server and were accepted: test records the site now holds. */
  created: number;
  /** Of those, the entries found again on the site and compared with what was typed. */
  readBack?: number;
  /** The ledger of those records, for cleanup. */
  records?: CreatedRecord[];
  /** The form on a phone: the keyboard, and the correct entry (never sent). */
  phone?: { result: 'ok' | 'problem' | 'not-found'; detail?: string };
  /** Several users writing at once: the answers to the same correct entry sent twice in a row,
   *  by several sessions at the same moment (one list per round), and by a double click. */
  together?: { sessions: number; inARow: (number | null)[]; atOnce: (number | null)[][]; doubleClick: number[] };
  /** The rate-limit probe of a login or password-reset form: what stopped it, if anything. */
  rateLimit?: { kind: 'login' | 'reset'; attempts: number; seconds: number; statuses: (number | null)[]; protection: string | null };
}

/** One test record a form created on the site. */
export interface CreatedRecord {
  case: string;
  method: string;
  /** The request that created it. */
  url: string;
  status: number;
  /** The record's own address, when the answer gave one — the only kind of address cleanup
   *  ever deletes (see cleanup.ts). */
  resource?: string;
  /** What was entered, to recognise the record as Proov's before deleting it. */
  marker: string[];
  cleanup?: { result: 'deleted' | 'gone' | 'kept' | 'failed'; detail: string; at: string };
}

/** The new record's own address from an accepted answer: the Location header, or the posted
 *  collection plus the returned id. Undefined when the answer does not name one. */
export function resourceOf(r: { method: string; url: string; location?: string; id?: string }): string | undefined {
  try {
    const posted = new URL(r.url);
    if (r.location) {
      const u = new URL(r.location, posted);
      if (u.pathname.replace(/\/$/, '') !== posted.pathname.replace(/\/$/, '')) return u.href;
    }
    if (r.id && r.method.toUpperCase() === 'POST') {
      const path = posted.pathname.replace(/\/$/, '');
      if (path.split('/').pop() !== r.id) return `${posted.origin}${path}/${encodeURIComponent(r.id)}`;
    }
  } catch {
    // An address that does not parse names no record.
  }
  return undefined;
}

const ANY_DIGIT = ['[0٠۰]', '[1١۱]', '[2٢۲]', '[3٣۳]', '[4٤۴]', '[5٥۵]', '[6٦۶]', '[7٧۷]', '[8٨۸]', '[9٩۹]'];

/** Anything a form run reports, with a number gone however a page wrote it: 050 000-0000, +966 50 000 0000
 *  or in Arabic digits, for 0500000000. A number too short to tell from other text is left alone. */
export function withoutNumber<T>(v: T, phone: string): T {
  const digits = phoneTail(phone);
  if (!digits) return v;
  const number =new RegExp(`(?:${ANY_DIGIT[0]}[\\s().-]*)*${digits.split('').map((d) => ANY_DIGIT[Number(d)]).join('[\\s().-]*')}`, 'g');
  const clean = (x: unknown): unknown => {
    if (typeof x === 'string') return x.replace(number, '•••');
    if (Array.isArray(x)) return x.map(clean);
    if (x && typeof x === 'object' && !(x instanceof Uint8Array)) return Object.fromEntries(Object.entries(x).map(([k, inner]) => [k, clean(inner)]));
    return x;
  };
  return clean(v) as T;
}

/** The entered values that identify a record as a Proov test: the plain test tokens first
 *  ("Proov Test", "[QA TEST" — they survive any escaping), then what was typed. */
export function markerOf(values: FormValues, testPhone?: string): string[] {
  const texts = Object.values(values).filter((v): v is string => typeof v === 'string' && v.trim().length >= 4 && v !== testPhone);
  const tokens = ['Proov Test', '[QA TEST'].filter((t) => texts.some((v) => v.includes(t)));
  return [...new Set([...tokens, ...texts])].slice(0, 4);
}

export interface FormTarget {
  url: string;
  role?: string;
  /** Open it on a phone (390 × 844, touch) instead of a computer. */
  phone?: boolean;
}

export interface FormTestOptions {
  /** Let correct entries (and up to two wrong ones the page let out) reach the server. */
  submit: boolean;
  /** Why nothing is sent though sending was asked for (the place the account is in was not named), in both languages. */
  heldBecause?: { en: string; ar: string };
  /** Email address for test entries (the site's Proov inbox when there is one). */
  email: string;
  /** The test phone number the site's owner saved, tried before Proov's own. */
  testPhone?: string;
  /** A fresh, prepared context for a page (logged in for a role's pages, site headers, …). */
  contextFor: (t: FormTarget) => Promise<BrowserContext>;
  /** A logged-in page as it loaded: 'live' when still logged in, 'renewed' when the site had
   *  ended the session and a new login replaced it (the next context carries it), 'ended' when
   *  it could not be renewed. */
  checkSession?: (t: FormTarget, finalUrl: string, html: string) => Promise<'live' | 'renewed' | 'ended'>;
  maxForms: number;
  /** Time budget for one form, all its cases included. */
  formBudgetMs?: number;
  /** Longest wait to find one page's forms, and to run one case (a page that stops responding). */
  pageLimitMs?: number;
  caseLimitMs?: number;
  /** Several users writing at once: this many sessions send each sendable form at the same
   *  moment (and one session presses send twice). Staging / test scans only; 0 = off. */
  together?: number;
  /** Check that login and password-reset forms limit repeated attempts (made-up accounts only). */
  rateLimits?: boolean;
  /** Also open each form on a phone: the on-screen keyboard, and the correct entry once more,
   *  never sent (default on). */
  phone?: boolean;
  saveShot: (name: string, body: Uint8Array) => Promise<string | null>;
  onProgress?: (done: number, total: number) => void;
}

export const TEST_VALUES = {
  first: 'Proov',
  last: 'Test',
  full: 'Proov Test',
  company: 'Proov Test Co.',
  city: 'Amman',
  zip: '11118',
  address: 'Proov Test Street 1',
  url: 'https://proovqa.com',
  message: '[QA TEST — please ignore] Sent by Proov (proovqa.com/bot)',
  mixed: `Proov Test — اختبار بروف 🙂 O'Brien & "Co"`,
};

const isText = (f: FormField) => !['checkbox', 'radio', 'select', 'file', 'number', 'range', 'date', 'datetime-local', 'time', 'month', 'week', 'color'].includes(f.type);

// Fictional by design: 555-01xx numbers are reserved for fiction in the North American plan.
// Used whole or not at all — a number cut or padded to fit a field could be someone's real one.
export const TEST_PHONES = ['+12025550123', '2025550123', '202-555-0123', '+1 202 555 0123'];

const matchesPattern = (v: string, f: FormField) => {
  if (!f.pattern) return true;
  try {
    return new RegExp(`^(?:${f.pattern})$`, 'u').test(v);
  } catch {
    return true; // a pattern this engine cannot read: the browser decides
  }
};

/** A value the field's own pattern refuses, to see whether the page enforces it; null when none of these does, or
 *  the pattern cannot be read here (a permissive pattern is not a missing check). */
const offPattern = (f: FormField): string | null => (f.pattern ? (['!!', 'x', '0', 'a b'].find((v) => !matchesPattern(v, f)) ?? null) : null);

/** Fit a value to the field's own length limits and pattern; null when no value fits. */
function fit(value: string, f: FormField, fallbacks: string[] = []): string | null {
  for (const v0 of [value, ...fallbacks]) {
    let v = f.maxLength !== undefined ? v0.slice(0, f.maxLength) : v0;
    if (f.minLength !== undefined && v.length < f.minLength) v = v.padEnd(f.minLength, 'x');
    if (matchesPattern(v, f)) return v;
  }
  return null;
}

/** The owner's own test number or a reserved fictional one, whichever the field takes as it is first, or null. */
const testPhone = (f: FormField, own?: string) =>
  [...(own ? [own] : []), ...TEST_PHONES].find((v) => (f.maxLength === undefined || v.length <= f.maxLength) && (f.minLength === undefined || v.length >= f.minLength) && matchesPattern(v, f)) ?? null;

const iso = (d: Date) => d.toISOString().slice(0, 10);

const hintOf = (f: FormField) => `${f.name} ${f.label} ${f.autocomplete ?? ''} ${f.placeholder ?? ''}`.toLowerCase();
const DATE_FORMAT = /^\s*(yyyy|mm|dd)([-/.])(yyyy|mm|dd)\2(yyyy|mm|dd)\s*$/i;

/** What a field takes: its type says, and for a plain text box its name, label and placeholder do. */
function takes(f: FormField): 'email' | 'phone' | 'url' | 'password' | 'date' | 'code' | 'text' | 'other' {
  if (f.type === 'email' || f.type === 'url' || f.type === 'password') return f.type;
  if (f.type === 'tel') return 'phone';
  if (!isText(f)) return 'other';
  if (f.type === 'textarea') return 'text';
  const hint = hintOf(f);
  if (/e-?mail|بريد/.test(hint)) return 'email';
  if (/phone|mobile|tel|whatsapp|جوال|هاتف/.test(hint)) return 'phone';
  if (DATE_FORMAT.test(f.placeholder ?? '') || /\b(dob|birth\w*|date)\b|تاريخ|ميلاد/.test(hint)) return 'date';
  if (/zip|postal|postcode|cc-number|cc-exp|cc-csc|card ?(number|no)|credit card|expir|cvv|cvc|security code|promo|coupon|voucher|discount|\botp\b|verification code|one-time code|الرمز البريدي|رمز التحقق|كود الخصم/.test(hint)) return 'code';
  if (/url|website/.test(hint)) return 'url';
  return 'text';
}

/** A birth date well in the past; any other date a week ahead. */
const dateFor = (f: FormField, now: Date) => (/\b(dob|birth\w*)\b|ميلاد/.test(hintOf(f)) ? new Date(Date.UTC(1990, 3, 15)) : new Date(now.getTime() + 7 * 86_400_000));

/** The date written the way the field's placeholder asks ("DD/MM/YYYY"), else YYYY-MM-DD. */
function inFormat(d: Date, placeholder = ''): string {
  const m = DATE_FORMAT.exec(placeholder);
  const parts: Record<string, string> = { yyyy: String(d.getUTCFullYear()), mm: String(d.getUTCMonth() + 1).padStart(2, '0'), dd: String(d.getUTCDate()).padStart(2, '0') };
  const order = m ? [m[1]!, m[3]!, m[4]!].map((t) => t.toLowerCase()) : [];
  return m && new Set(order).size === 3 ? order.map((t) => parts[t]).join(m[2]) : iso(d);
}

/** A code Proov can rightly fill (a postcode; a card's number, expiry and CVC in the published test card's form, on
 *  forms it never sends); null for one only the site hands out (a promo or one-time code). */
function codeValue(f: FormField, now: Date): string | null {
  const hint = hintOf(f);
  if (/zip|postal|postcode|الرمز البريدي/.test(hint)) return fit(TEST_VALUES.zip, f, ['12345']);
  if (/cvv|cvc|security code|cc-csc/.test(hint)) return fit('123', f);
  if (/expir|cc-exp/.test(hint)) {
    const d = new Date(now.getTime() + 2 * 365 * 86_400_000);
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = String(d.getUTCFullYear());
    return fit(`${mm}/${yyyy.slice(2)}`, f, [`${mm}/${yyyy}`, `${mm}${yyyy.slice(2)}`]);
  }
  if (/cc-number|card ?(number|no)|credit card/.test(hint)) return fit('4242424242424242', f, ['4242 4242 4242 4242']);
  return null;
}

/** A realistic, clearly-test value for a field, or null when it should stay empty. */
export function validValue(f: FormField, email: string, now = new Date(), phone?: string): string | boolean | null {
  const hint = hintOf(f);
  switch (f.type) {
    case 'checkbox':
      return f.required ? true : null;
    case 'radio':
    case 'select':
      return f.options?.[0] ?? null;
    case 'email':
      return email;
    case 'tel':
      return testPhone(f, phone);
    case 'url':
      return TEST_VALUES.url;
    case 'number':
    case 'range': {
      const lo = f.min ?? (f.max !== undefined ? Math.min(1, f.max) : 1);
      const hi = f.max ?? lo + 10;
      return String(Math.round((lo + Math.min(hi, lo + 10)) / 2));
    }
    case 'date':
      return iso(dateFor(f, now));
    case 'datetime-local':
      return `${iso(new Date(now.getTime() + 7 * 86_400_000))}T10:30`;
    case 'time':
      return '10:30';
    case 'month':
      return iso(new Date(now.getTime() + 31 * 86_400_000)).slice(0, 7);
    case 'color':
      return '#3366ff';
    case 'file':
      return true;
    case 'password':
      return 'Str0ng!Passw0rd-proov';
    case 'textarea':
      return fit(TEST_VALUES.message, f, ['Proov test message']);
    default:
      switch (takes(f)) {
        case 'email':
          return email;
        case 'phone':
          return testPhone(f, phone);
        case 'date':
          return fit(inFormat(dateFor(f, now), f.placeholder), f);
        case 'url':
          return TEST_VALUES.url;
        case 'code':
          return codeValue(f, now);
      }
      if (/first|given/.test(hint)) return fit(TEST_VALUES.first, f);
      if (/last|family|surname/.test(hint)) return fit(TEST_VALUES.last, f);
      if (/company|business|organi[sz]ation|شركة/.test(hint)) return fit(TEST_VALUES.company, f);
      if (/city|town|مدينة/.test(hint)) return fit(TEST_VALUES.city, f);
      if (/address|street|عنوان/.test(hint)) return fit(TEST_VALUES.address, f);
      if (/price|amount|qty|quantity|count|age|year/.test(hint)) return fit('1', f, ['10', '2026']);
      return fit(TEST_VALUES.full, f, ['ProovTest', 'Proov123', '12345']);
  }
}

interface CaseSpec {
  name: string;
  entered: string;
  expected: 'stopped' | 'accepted';
  values: FormValues;
  /** A wrong entry the server may see only when the page lets it out (permission on). */
  probe?: boolean;
  /** Severity of a failure to stop it: some checks are reported as "needs review" only. */
  weak?: boolean;
  /** The field the case is about (for "only required" / single wrong value). */
  field?: FormField;
}

const fieldName = (f: FormField) => f.label.replace(/\s*\*\s*$/, '').trim() || f.name || f.type;

/** Required fields no safe test value fits (a phone field that takes no reserved number, a rule
 *  no test value meets). */
export function noTestValue(form: FoundForm, email: string, phone?: string): FormField[] {
  return form.fields.filter((f) => f.required && validValue(f, email, undefined, phone) === null);
}

/** The cases for one form, in the order a person would try them. */
export function casesFor(form: FoundForm, email: string, phone?: string): CaseSpec[] {
  const valid: FormValues = Object.fromEntries(form.fields.map((f) => [f.key, validValue(f, email, undefined, phone)]));
  const required = form.fields.filter((f) => f.required);
  const optional = form.fields.filter((f) => !f.required && valid[f.key] !== null);
  const out: CaseSpec[] = [];
  if (form.kind === 'search') {
    const q = form.fields.find(isText);
    if (q) {
      out.push({ name: 'Search for a word', entered: `${fieldName(q)}: test`, expected: 'accepted', values: { [q.key]: 'test' } });
      out.push({ name: 'Arabic, emoji and quotes', entered: `${fieldName(q)}: ${TEST_VALUES.mixed}`, expected: 'accepted', values: { [q.key]: TEST_VALUES.mixed } });
    }
    return out;
  }
  if (required.length) out.push({ name: 'Empty form', entered: 'nothing', expected: 'stopped', values: {}, probe: true });
  // A required field left empty would stop every other case for the wrong reason.
  if (required.some((f) => valid[f.key] === null)) return out;
  if (required.length && optional.length) {
    out.push({
      name: 'Only the required fields',
      entered: `${required.map(fieldName).join(', ')}; ${optional.map(fieldName).join(', ')} left empty`,
      expected: 'accepted',
      values: Object.fromEntries(form.fields.map((f) => [f.key, f.required ? valid[f.key]! : null])),
    });
  }
  // Free-text fields only: spaces in an email, phone or date field would be stopped by the format check
  // and hide whether the page accepts a name made of spaces.
  const requiredText = required.filter((f) => takes(f) === 'text');
  if (requiredText.length) {
    out.push({
      name: 'Spaces only in required fields',
      entered: `${requiredText.map(fieldName).join(', ')}: "   "`,
      expected: 'stopped',
      values: { ...valid, ...Object.fromEntries(requiredText.map((f) => [f.key, '   '])) },
      probe: true,
      weak: true,
    });
  }
  // One wrong value at a time, from the input engine (equivalence classes and boundaries).
  const wrong: CaseSpec[] = [];
  for (const f of form.fields) {
    if (['checkbox', 'radio', 'select', 'file', 'password', 'date', 'datetime-local', 'time', 'month', 'week', 'color', 'range'].includes(f.type)) continue;
    const spec = {
      name: f.name,
      type: f.type === 'textarea' ? 'text' : f.type,
      required: f.required,
      ...(f.minLength !== undefined ? { minLength: f.minLength } : {}),
      ...(f.maxLength !== undefined ? { maxLength: f.maxLength } : {}),
      ...(f.min !== undefined ? { min: f.min } : {}),
      ...(f.max !== undefined ? { max: f.max } : {}),
      ...(f.pattern ? { pattern: f.pattern } : {}),
    };
    const inputs = buildInputs(spec).filter((i) => i.expect === 'reject' && !['empty', 'whitespace'].includes(i.class));
    if (f.type === 'tel') inputs.push({ value: 'call me maybe', class: 'wrong-format', expect: 'reject', note: 'letters in a phone number' });
    const refused = offPattern(f);
    if (refused !== null) inputs.push({ value: refused, class: 'wrong-format', expect: 'reject', note: `does not match the pattern ${f.pattern}` });
    for (const i of inputs.slice(0, 3)) {
      wrong.push({
        name: `${fieldName(f)}: ${i.note}`,
        entered: `${fieldName(f)}: ${i.value.length > 40 ? `${i.value.slice(0, 20)}… (${i.value.length} characters)` : `"${i.value}"`}`,
        expected: 'stopped',
        values: { ...valid, [f.key]: i.value },
        probe: true,
        field: f,
      });
    }
  }
  // An upload that asks for certain types (images, PDFs …) gets a plain-text file: the page or
  // the server must refuse it (browsers do not enforce "accept" for a script-set file).
  for (const f of form.fields) {
    if (f.type !== 'file' || !f.accept || /(^|,)\s*(\.txt|text\/\*|text\/plain|\*\/\*)\s*(,|$)/i.test(f.accept)) continue;
    wrong.push({
      name: `${fieldName(f)}: a file of the wrong type`,
      entered: `${fieldName(f)}: proov-test.txt (plain text; the field asks for ${f.accept})`,
      expected: 'stopped',
      values: { ...valid, [f.key]: 'wrong-type' },
      probe: true,
      field: f,
    });
  }
  out.push(...wrong.slice(0, 8));
  const texts = form.fields.filter((f) => takes(f) === 'text' && valid[f.key] !== null && !f.pattern);
  if (texts.length) {
    out.push({
      name: 'Arabic, emoji and quotes',
      entered: `${texts.map(fieldName).join(', ')}: ${TEST_VALUES.mixed}`,
      expected: 'accepted',
      values: { ...valid, ...Object.fromEntries(texts.map((f) => [f.key, fit(TEST_VALUES.mixed, f) ?? valid[f.key]!])) },
    });
  }
  // A form where Proov can rightly fill nothing (only a promo code) has no correct entry to try.
  if (form.fields.some((f) => valid[f.key] !== null)) out.push({ name: 'Complete, correct entry', entered: 'every field filled with test data', expected: 'accepted', values: valid });
  return out;
}

/** Adds a sentence to the form's note, in both languages. */
export function addNote(report: Pick<FormReport, 'note' | 'noteAr'>, said: Said): void {
  report.note = report.note ? `${report.note} ${said.en}` : said.en;
  report.noteAr = report.noteAr ? `${report.noteAr} ${said.ar}` : said.ar;
}

/** Why a form may not be sent, or null when it may (with permission). */
function noSendReason(form: FoundForm): Said | null {
  if (form.kind === 'account')
    return {
      en: 'Account forms (sign-up, password changes) are checked without sending — Proov never creates accounts or changes passwords.',
      ar: 'نماذج الحساب (التسجيل وتغيير كلمة المرور) تُفحص دون إرسال — Proov لا ينشئ حسابات ولا يغيّر كلمات المرور أبداً.',
    };
  if (form.hasCaptcha) return { en: 'The form has a CAPTCHA: checked without sending (Proov never solves CAPTCHAs).', ar: 'في النموذج CAPTCHA: فُحص دون إرسال (Proov لا يحلّ CAPTCHA أبداً).' };
  return null;
}

/** Why a form is not tested at all, or null. */
function skipReason(form: FoundForm): Said | null {
  if (form.kind === 'login')
    return {
      en: 'Login form — tested through the site’s test logins, never with made-up passwords (accounts may lock).',
      ar: 'نموذج دخول — يُختبر بحسابات الاختبار الخاصة بالموقع، لا بكلمات مرور مختلقة أبداً (قد تُقفل الحسابات).',
    };
  if (form.kind === 'payment') return { en: 'Payment form — never filled.', ar: 'نموذج دفع — لا يُملأ أبداً.' };
  const risk = labelRisk(form.submitLabel);
  if (risk === 'switches-account') return { en: `"${form.submitLabel}" takes the account to another workspace — never pressed.`, ar: `"${form.submitLabel}" ينقل الحساب إلى مساحة عمل أخرى — لا يُضغط أبداً.` };
  if (risk)
    return { en: `"${form.submitLabel}" deletes, cancels or logs out — never pressed.`, ar: `"${form.submitLabel}" يحذف أو يلغي أو يسجّل الخروج — لا يُضغط أبداً.` };
  return null;
}

/** Named files a case can upload instead of the sample (see casesFor). */
const OTHER_FILES = {
  'wrong-type': { name: 'proov-test.txt', mimeType: 'text/plain', buffer: Buffer.from('Proov test file — plain text, not the type this field asks for (proovqa.com/bot)\n') },
};

const SAMPLE_FILE = {
  name: 'proov-test.png',
  mimeType: 'image/png',
  // 1×1 transparent PNG
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
};

/** Every run of a case uploads the same files (the probe and the second try included). */
const UPLOADS = { file: SAMPLE_FILE, files: OTHER_FILES };

interface Judged {
  result: FormCaseResult['result'];
  detail: string;
  candidate?: Omit<DetectorCandidate, 'detector' | 'locator'>;
}

const names = (keys: string[], form: FoundForm) => keys.map((k) => fieldName(form.fields.find((f) => f.key === k)!)).join(', ');

/** What a case's outcome means: fine, a bug, or something a person should look at. */
// What a page says after a send: that it went wrong, or that it was done ("Thank you! Your order … has been placed").
const SAYS_WRONG = /invalid|required|error|wrong|must|fail|غير صالح|مطلوب|خطأ|فشل/i;
const SAYS_DONE = /\b(thank you|thanks|success(ful(ly)?)?|has been (placed|sent|received|submitted|saved|created|added)|we(?:'ve| have)? (got|received))\b|شكرا|شكراً|بنجاح/i;
const saysDone = (o: CaseOutcome) => !o.invalid.length && o.messages.some((m) => SAYS_DONE.test(m)) && !o.messages.some((m) => SAYS_WRONG.test(m));

export function judge(c: CaseSpec, o: CaseOutcome, form: FoundForm, formName: string, whyNotSent = 'sending was off'): Judged {
  const said = o.messages.length ? ` The page said: "${o.messages.slice(0, 2).join(' / ')}".` : '';
  if (o.scriptErrors.length) {
    return {
      result: 'bug',
      detail: `A script error was thrown when the form was sent: ${o.scriptErrors[0]}`,
      candidate: { ruleId: 'form-script-error', category: 'functional', severity: 'S3', oracle: 'purpose', deterministic: false, reproductions: 2, title: `${formName}: script error when sending "${c.name}"`, detail: o.scriptErrors[0]! },
    };
  }
  if (o.status !== undefined && o.status >= 500) {
    return {
      result: 'bug',
      detail: `The server failed with HTTP ${o.status}.${said}`,
      candidate: {
        ruleId: 'form-server-error',
        category: 'functional',
        severity: 'S2',
        oracle: 'purpose',
        deterministic: false,
        reproductions: 2,
        title: `${formName}: the server fails (HTTP ${o.status}) on "${c.name}"`,
        detail: `Entered: ${c.entered}. The server answered HTTP ${o.status}.${said}`,
      },
    };
  }
  if (c.expected === 'stopped') {
    if (!o.attempted && saysDone(o)) {
      return {
        result: 'review',
        detail: `The page took it and said it was done, without sending anything.${said}`,
        candidate: {
          ruleId: 'form-validation-missing',
          category: 'functional',
          severity: 'S3',
          oracle: 'purpose',
          deterministic: false,
          reproductions: 1,
          needsReview: true,
          title: `${formName}: the page does not stop "${c.name}"`,
          detail: `Entered: ${c.entered}. The page took it without a warning and said it was done.${said}`,
        },
      };
    }
    if (!o.attempted) {
      if (o.invalid.length || o.messages.length) return { result: 'ok', detail: `Stopped${o.invalid.length ? ` — ${names(o.invalid, form)} marked as wrong` : ''}.${said}` };
      return {
        result: 'bug',
        detail: 'Nothing was sent and nothing on the page says what is wrong.',
        candidate: {
          ruleId: 'form-error-not-shown',
          category: 'functional',
          severity: 'S3',
          oracle: 'purpose',
          deterministic: false,
          reproductions: 2,
          title: `${formName}: no error message when the entry is wrong ("${c.name}")`,
          detail: `Entered: ${c.entered}. The form did not send, but no field was marked and no message appeared — a person would not know what to fix.`,
        },
      };
    }
    if (o.stopped) {
      return {
        result: 'review',
        detail: `The page let it go out — Proov stopped it before the server. Whether the server rejects it is not known (${whyNotSent}).`,
        candidate: {
          ruleId: 'form-validation-missing',
          category: 'functional',
          severity: 'S3',
          oracle: 'purpose',
          deterministic: false,
          reproductions: 1,
          needsReview: true,
          title: `${formName}: the page does not stop "${c.name}"`,
          detail: `Entered: ${c.entered}. The page sent it without a warning (Proov stopped the request; ${whyNotSent}). The server may still reject it.`,
        },
      };
    }
    // Sent with permission: the server's answer decides.
    if (o.status !== undefined && o.status >= 400) {
      if (o.invalid.length || o.messages.length) return { result: 'ok', detail: `The server refused it (HTTP ${o.status}).${said}` };
      return {
        result: 'bug',
        detail: `The server refused it (HTTP ${o.status}) but the page shows no message.`,
        candidate: {
          ruleId: 'form-error-not-shown',
          category: 'functional',
          severity: 'S3',
          oracle: 'purpose',
          deterministic: true,
          reproductions: 1,
          title: `${formName}: no error message when the server refuses "${c.name}"`,
          detail: `Entered: ${c.entered}. The server answered HTTP ${o.status}, and the page shows nothing — the person does not learn why.`,
        },
      };
    }
    if (o.invalid.length || o.messages.some((m) => SAYS_WRONG.test(m))) {
      return { result: 'ok', detail: `The server answered, and the page shows the error.${said}` };
    }
    return {
      result: c.weak ? 'review' : 'bug',
      detail: `The server accepted it${o.status ? ` (HTTP ${o.status})` : ''} — a wrong entry was saved.${said}`,
      candidate: {
        ruleId: 'form-invalid-accepted',
        category: 'functional',
        severity: c.weak ? 'S3' : 'S2',
        oracle: 'purpose',
        deterministic: true,
        reproductions: 1,
        ...(c.weak ? { needsReview: true } : {}),
        title: `${formName}: the server accepts "${c.name}"`,
        detail: `Entered: ${c.entered}. The server answered${o.status ? ` HTTP ${o.status}` : ''} with no error — wrong data is saved.${said}`,
      },
    };
  }
  // expected: accepted
  if (!o.attempted) {
    const optionalMarked = o.invalid.filter((k) => !form.fields.find((f) => f.key === k)?.required);
    if (c.name === 'Only the required fields' && optionalMarked.length) {
      return {
        result: 'bug',
        detail: `${names(optionalMarked, form)} ${optionalMarked.length > 1 ? 'are' : 'is'} not marked required, but the form will not send without ${optionalMarked.length > 1 ? 'them' : 'it'}.${said}`,
        candidate: {
          ruleId: 'form-optional-required',
          category: 'functional',
          severity: 'S3',
          oracle: 'purpose',
          deterministic: false,
          reproductions: 2,
          title: `${formName}: "${names(optionalMarked, form)}" is required but not marked as required`,
          detail: `Left empty: ${names(optionalMarked, form)}. The form refused to send, but the field has no required mark (no * or required attribute).${said}`,
        },
      };
    }
    if (saysDone(o)) return { result: 'ok', detail: `Taken by the page, which said it was done; it sent nothing a server would see.${said}` };
    if (o.invalid.length || o.messages.length) {
      return {
        result: 'review',
        detail: `A correct entry was refused${o.invalid.length ? ` — ${names(o.invalid, form)} marked as wrong` : ''}.${said} Proov's test value may not fit a rule the page does not state.`,
        candidate: {
          ruleId: 'form-valid-refused',
          category: 'functional',
          severity: 'S3',
          oracle: 'purpose',
          deterministic: false,
          reproductions: 2,
          needsReview: true,
          title: `${formName}: a correct entry is refused ("${c.name}")`,
          detail: `Entered: ${c.entered}.${o.invalid.length ? ` Marked as wrong: ${names(o.invalid, form)}.` : ''}${said}`,
        },
      };
    }
    if (o.notFilled.length) return { result: 'review', detail: `Proov could not fill ${names(o.notFilled, form)}, so the form could not be sent.` };
    // "Add tag" beside "Tag 1, Tag 2" adds a row to the form; the form is saved by another button.
    if (o.changed) return { result: 'review', detail: `Pressing "${form.submitLabel || 'submit'}" changed the page but sent nothing and showed no message: it may add a row or a field to the form rather than save it.` };
    return {
      result: 'bug',
      detail: 'Pressing the button did nothing: nothing was sent and no message appeared.',
      candidate: {
        ruleId: 'form-submit-does-nothing',
        category: 'functional',
        severity: 'S2',
        oracle: 'purpose',
        deterministic: false,
        reproductions: 2,
        title: `${formName}: pressing "${form.submitLabel || 'submit'}" does nothing`,
        detail: `Entered: ${c.entered}. Nothing was sent, no field was marked and no message appeared.`,
      },
    };
  }
  if (o.stopped) return { result: 'ok', detail: `Accepted by the page (not sent: ${whyNotSent}).` };
  if (o.status !== undefined && o.status >= 400) {
    return {
      result: 'review',
      detail: `The server refused a correct entry (HTTP ${o.status}).${said}`,
      candidate: {
        ruleId: 'form-valid-refused',
        category: 'functional',
        severity: 'S3',
        oracle: 'purpose',
        deterministic: true,
        reproductions: 1,
        needsReview: true,
        title: `${formName}: the server refuses a correct entry ("${c.name}")`,
        detail: `Entered: ${c.entered}. HTTP ${o.status}.${said}`,
      },
    };
  }
  // A search answers with its results, not a word that it saved: no confirmation is owed (the list check judges results).
  if (form.kind === 'search') return { result: 'ok', detail: `Searched${o.status ? ` (HTTP ${o.status})` : ''}.${said}` };
  if (!o.navigated && !o.messages.length) {
    return {
      result: 'review',
      detail: `Sent and accepted${o.status ? ` (HTTP ${o.status})` : ''}, but nothing on the page confirms it.`,
      candidate: {
        ruleId: 'form-no-confirmation',
        category: 'functional',
        severity: 'S4',
        oracle: 'purpose',
        deterministic: true,
        reproductions: 1,
        observation: true,
        title: `${formName}: saved, but the page does not confirm it`,
        detail: 'The server accepted the entry, but no message, page change or update tells the person it worked.',
      },
    };
  }
  return { result: 'ok', detail: `Sent and accepted${o.status ? ` (HTTP ${o.status})` : ''}.${said}` };
}

interface Located {
  target: FormTarget;
  signature: string;
  openedWith?: string;
}

const LOGGED_OUT = 'The test account was logged out by the site and could not log in again.';

/** Load the target in a fresh context (added to `ctxs`, which the caller closes). A logged-in
 *  page that shows the login form gets one new login and is loaded again; `ended` when that
 *  did not bring the session back. */
async function load(t: FormTarget, opts: FormTestOptions, ctxs: BrowserContext[]): Promise<{ page: Page; ended: boolean; offSite?: string }> {
  for (let renewed = false; ; renewed = true) {
    const ctx = await opts.contextFor(t);
    ctxs.push(ctx);
    const page = await ctx.newPage();
    // "Press OK to proceed!" before a form goes: OK, as the person sending it would; what is sent stays under the case's rule.
    page.on('dialog', answerDialog);
    // From before the page opens: what it throws on opening is then known, and not taken for the form's doing.
    await watchErrors(page);
    await page.goto(t.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    // A page that moved to another host (a hosted sign-in, a form service) is not this site:
    // nothing is typed or sent there.
    if (!isOnSite(page.url(), t.url)) return { page, ended: false, offSite: new URL(page.url()).hostname };
    if (!t.role || !opts.checkSession) return { page, ended: false };
    const state = await opts.checkSession(t, page.url(), await page.content());
    if (state === 'live') return { page, ended: false };
    if (state === 'ended' || renewed) return { page, ended: true };
    await ctx.close().catch(() => {});
  }
}

/** Press the button that opens a form's dialog. With `block`, every write from the page is
 *  stopped while it opens: opening a dialog must not save anything. */
async function openDialog(page: Page, label: string, block: boolean): Promise<void> {
  const guard = async (route: Parameters<Parameters<Page['route']>[1]>[0]) =>
    block && !['GET', 'HEAD', 'OPTIONS'].includes(route.request().method()) ? route.abort('blockedbyclient') : route.fallback();
  const unroute = await addRoute(page, guard);
  await opener(page, label).first().click({ timeout: 3000 }).catch(() => {});
  // A dialog may load what it offers (services, staff) before it shows its form; a link opens a page of its own.
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(500);
  await unroute().catch(() => {});
}

/** A button, or a link ("New client" that opens a page of its own), named `label`. */
const opener = (page: Page, label: string | RegExp) => {
  const name = typeof label === 'string' ? { name: label, exact: true } : { name: label };
  return page.getByRole('button', name).or(page.getByRole('link', name));
};

/** Openers tried on one page: each is a fresh load, all within the page's time. */
const MAX_OPENERS = 4;

type PhoneLook = { missing: string } | { kb: Awaited<ReturnType<typeof keyboardHides>>; o: CaseOutcome; form: FoundForm };

/** The form on a phone (390 × 844, touch): with the on-screen keyboard open, is a field or the
 *  submit button hidden; and can the correct entry be made and sent as it was on a computer?
 *  Nothing is sent — every request the form makes is stopped. What fails is looked at again on
 *  a fresh load before it counts as a bug. */
async function checkOnPhone(loc: Located, desk: FoundForm, formName: string, correct: { values: FormValues; o: CaseOutcome }, report: FormReport, opts: FormTestOptions): Promise<Omit<DetectorCandidate, 'detector' | 'locator'>[]> {
  const look = async (): Promise<PhoneLook> => {
    const ctxs: BrowserContext[] = [];
    try {
      return await within(opts.caseLimitMs ?? CASE_LIMIT_MS, 'the phone check', async () => {
        const opened = await reopen({ ...loc, target: { ...loc.target, phone: true } }, opts, true, ctxs);
        if ('missing' in opened) return { missing: opened.missing };
        const kb = await keyboardHides(opened.page, opened.form);
        const o = await runFormCase(opened.page, opened.form, phoneValues(desk, opened.form, correct.values), { send: false, evidence: true, ...UPLOADS, ...(opts.testPhone ? { hide: [opts.testPhone] } : {}) });
        return { kb, o, form: opened.form };
      });
    } catch (e) {
      return { missing: (e as Error).message.split('\n')[0] || 'the phone check could not run' };
    } finally {
      for (const x of ctxs) await x.close().catch(() => {});
    }
  };
  const judgePhone = (r: Exclude<PhoneLook, { missing: string }>, reproductions: number) => {
    const out: Omit<DetectorCandidate, 'detector' | 'locator'>[] = keyboardFindings(formName, r.kb.problems, reproductions);
    const d = correct.o;
    const p = r.o;
    const base = { category: 'responsive' as const, oracle: 'purpose' as const, deterministic: false, reproductions, viewport: 'mobile', setup: 'Use a phone (390 × 844, touch)', ...(p.evidence ? { shot: p.evidence } : {}) };
    const label = (form: FoundForm, k: string) => fieldName(form.fields.find((f) => f.key === k) ?? { key: k, label: k, name: k } as FormField);
    const deskMissed = new Set(d.notFilled.map((k) => label(desk, k)));
    const lost = p.notFilled.map((k) => label(r.form, k)).filter((l) => !deskMissed.has(l));
    if (lost.length) {
      out.push({
        ...base,
        ruleId: 'mobile-form-field-unusable',
        severity: 'S2',
        title: `${formName}: "${lost[0]}" cannot be filled in on a phone`,
        detail: `On a 390px phone Proov could not type into ${lost.map((l) => `"${l}"`).join(', ')} (hidden, covered or not editable); on a computer the same form takes the entry.`,
      });
    } else if (d.attempted && !p.attempted && !p.invalid.length) {
      const why = p.pressFailed ? (p.pressFailed.startsWith('<') ? `: ${p.pressFailed} is on top of it` : ` (${p.pressFailed})`) : ', and nothing was sent';
      out.push({
        ...base,
        ruleId: 'mobile-form-cant-send',
        severity: 'S2',
        title: `${formName}: the form cannot be sent on a phone`,
        detail: `On a computer the correct entry is sent. On a 390px phone the same entry was typed, but pressing "${r.form.submitLabel}" did not send it${why}.`,
      });
    } else if (!d.invalid.length && p.invalid.length) {
      const wrong = p.invalid.map((k) => label(r.form, k));
      out.push({
        ...base,
        ruleId: 'mobile-form-refuses-entry',
        severity: 'S3',
        title: `${formName}: on a phone the form marks "${wrong[0]}" as wrong`,
        detail: `The same correct entry is accepted by the form on a computer; on a 390px phone the form marks ${wrong.map((l) => `"${l}"`).join(', ')} as wrong.`,
      });
    }
    return out;
  };

  const first = await look();
  if ('missing' in first) {
    report.phone = { result: 'not-found', detail: first.missing };
    addNote(report, { en: `On a phone the form was not checked: ${first.missing}`, ar: `لم يُفحص النموذج على الهاتف: ${first.missing}` });
    return [];
  }
  const found = judgePhone(first, 1);
  report.phone = found.length ? { result: 'problem' } : { result: 'ok' };
  if (!found.length) return [];
  // Seen once: looked at again on a fresh load. What shows twice is proven; the rest stays for review.
  const again = await look();
  const twice = 'missing' in again ? [] : judgePhone(again, 2).map((c) => c.ruleId);
  return found.map((c) => (twice.includes(c.ruleId) ? { ...c, reproductions: 2 } : c));
}

/** The correct entry, keyed by the phone page's fields: the same field by name (and type), else
 *  by its place in the form (the form was found by the same signature, so the fields line up). */
function phoneValues(desk: FoundForm, phone: FoundForm, values: FormValues): FormValues {
  const out: FormValues = {};
  phone.fields.forEach((f, i) => {
    const twin = desk.fields.find((d) => d.name && d.name === f.name && d.type === f.type) ?? desk.fields[i];
    if (twin && values[twin.key] !== undefined) out[f.key] = values[twin.key]!;
  });
  return out;
}

/** Load the page (and open the dialog) fresh, and find the form again. */
async function reopen(loc: Located, opts: FormTestOptions, block: boolean, ctxs: BrowserContext[]): Promise<{ page: Page; form: FoundForm } | { missing: string }> {
  const { page, ended, offSite } = await load(loc.target, opts, ctxs);
  if (ended) return { missing: LOGGED_OUT };
  if (offSite) return { missing: `The page moved to ${offSite}, which is not this site.` };
  if (loc.openedWith) await openDialog(page, loc.openedWith, block);
  const form = (await findForms(page)).find((f) => f.signature === loc.signature);
  if (!form) {
    await page.close().catch(() => {});
    return { missing: 'The form could not be found again on a fresh load.' };
  }
  return { page, form };
}

/** Find the distinct forms on the pages (including dialogs behind "Add …" buttons). */
/** Longest Proov waits to find a page's forms, and to run one case (FormTestOptions can lower them). */
const PAGE_LIMIT_MS = 60_000;
const CASE_LIMIT_MS = 45_000;

/** A page whose script never ends answers no call, and a call Playwright makes into the page has
 *  no time limit of its own. The work races a timer; the caller's \`finally\` then closes the
 *  page's contexts, which ends the stuck call (its late rejection is handled by the race). */
async function within<T>(ms: number, what: string, work: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`the page stopped responding: ${what} did not finish within ${Math.round(ms / 1000)} s`)), ms);
  });
  try {
    return await Promise.race([work(), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** How many sessions send a form together and in how many rounds (the second only confirms
 *  what the first found), and how many attempts the rate-limit probe makes. */
export const TOGETHER_ROUNDS = 2;
export const RATE_PROBE = { login: 15, reset: 6, budgetMs: 90_000 };

/** A password-reset form: one address field, asking for a link or code. */
const RESET = /forgot|reset|recover|lost.?password|نسيت|استعادة|إعادة تعيين|استرجاع/i;
const isResetForm = (form: FoundForm) =>
  form.kind === 'data' && form.fields.some((f) => f.type === 'email') && form.fields.length <= 2 && RESET.test(`${form.submitLabel} ${form.fields.map((f) => f.label).join(' ')}`);

/** Why the rate-limit probe must not run on this form, or null. It runs only where a visitor
 *  arrives (never in a logged-in session, so no real account is ever tried), never presses a
 *  button that deletes, cancels or logs out, and a "login" must ask for an account as well as a
 *  password (a lone password field confirms a password, it does not sign in). */
function probeRefusal(loc: Located & { form: FoundForm }, kind: 'login' | 'reset'): Said | null {
  const { form } = loc;
  if (loc.target.role)
    return {
      en: 'the page needs a login, and the check runs only where a visitor arrives, so no real account is ever tried',
      ar: 'الصفحة تحتاج إلى دخول، والفحص يعمل فقط حيث يصل الزائر، فلا يُجرَّب أي حساب حقيقي أبداً',
    };
  const risk = labelRisk(form.submitLabel);
  if (risk === 'switches-account') return { en: `its button "${form.submitLabel}" takes the account to another workspace`, ar: `زرّه "${form.submitLabel}" ينقل الحساب إلى مساحة عمل أخرى` };
  if (risk) return { en: `its button "${form.submitLabel}" deletes, cancels or logs out`, ar: `زرّه "${form.submitLabel}" يحذف أو يلغي أو يسجّل الخروج` };
  if (kind === 'login') {
    const password = form.fields.some((f) => f.type === 'password');
    const account = form.fields.some((f) => f.type === 'email' || (f.type !== 'password' && /user|login|mail|account|phone|mobile|اسم|بريد|جوال|هاتف/i.test(`${f.name} ${f.label}`)));
    if (!password || !account) return { en: 'it does not ask for an account and a password, so it is not a sign-in form', ar: 'لا يطلب حساباً وكلمة مرور، فليس نموذج دخول' };
  }
  return null;
}

/** What a site says, or shows, when it limits attempts. */
const TOO_MANY = /too many|try again (later|in)|temporarily (locked|blocked|disabled)|rate.?limit|slow down|محاولات كثيرة|عدد كبير من المحاولات|حاول (مرة أخرى )?لاحق|مؤقت/i;
const CAPTCHA_ON_PAGE = 'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha, .cf-turnstile';

/** The requests of several sessions wait until all of them are ready (or a few seconds after
 *  the first), then leave together. */
function atOnce(sessions: number, waitMs = 6000): HoldUntil {
  let arrivedCount = 0;
  let open!: () => void;
  const release = new Promise<void>((r) => (open = r));
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    release,
    arrived: () => {
      arrivedCount++;
      timer ??= setTimeout(open, waitMs);
      if (arrivedCount >= sessions) {
        clearTimeout(timer);
        open();
      }
    },
  };
}

const saved = (st: number | null | undefined): st is number => st !== null && st !== undefined && st < 400;

/** The correct entry as one the site has not seen yet: a tag after "+" in the email and after
 *  Proov's own test text. Everything else stays as it was, so the form's rules still pass. */
export function freshEntry(values: FormValues, form: FoundForm, tag: string): FormValues {
  const out: FormValues = { ...values };
  const letters = tag.replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!);
  for (const f of form.fields) {
    const v = values[f.key];
    if (typeof v !== 'string') continue;
    // The tagged value still has to pass the field's own rules (length, pattern) — a name field
    // that takes letters only gets a letters-only tag — or the correct entry would be refused.
    // An address is tagged in whatever field holds it, not only in type="email".
    if (/^[^@\s+]+@[^@\s]+$/.test(v)) out[f.key] = fit(v.replace('@', `+${tag}@`), f) ?? v;
    else if (v.includes('Proov Test')) out[f.key] = fit(`${v} ${tag}`, f, [`${v} ${letters}`]) ?? v;
  }
  return out;
}
const list = (sts: (number | null)[]) => sts.map((x) => (x === null ? 'no answer' : `HTTP ${x}`)).join(', ');

/** The record an accepted send created, for the cleanup ledger. */
function ledger(report: FormReport, caseName: string, o: CaseOutcome, loc: Located, values: FormValues, testPhone?: string): void {
  // Every save the send made: a double click can save twice. Only the first answer carries an
  // address Proov can delete by; the others are listed with the entry's marker, to be found by it.
  const saves = Math.max(saved(o.status) ? 1 : 0, o.statuses.filter((x) => x < 400).length);
  for (let i = 0; i < saves; i++) {
    report.created++;
    const r = i === 0 ? o.record : undefined;
    const resource = r ? resourceOf(r) : undefined;
    report.records!.push({ case: caseName, method: r?.method ?? 'POST', url: r?.url ?? loc.target.url, status: (i === 0 ? o.status : o.statuses.filter((x) => x < 400)[i]) ?? 200, ...(resource ? { resource } : {}), marker: markerOf(values, testPhone) });
  }
}

type Judgement = Omit<DetectorCandidate, 'detector' | 'locator'>;

/** Several users writing at once (opt-in, staging / test): the correct entry the site saved
 *  (`sent`) is sent again in a row; then new variants of it (`c`) by several sessions at the same
 *  moment and by a double click. The site's own answer to "the same entry twice in a row" is
 *  the oracle. */
async function writeTogether(
  loc: Located & { form: FoundForm },
  c: CaseSpec,
  sent: FormValues,
  formName: string,
  firstStatus: number,
  report: FormReport,
  opts: FormTestOptions,
): Promise<Judgement[]> {
  const sessions = opts.together ?? 0;
  const out: Judgement[] = [];
  const summary: NonNullable<FormReport['together']> = { sessions, inARow: [firstStatus], atOnce: [], doubleClick: [] };
  report.together = summary;
  const caseLimit = opts.caseLimitMs ?? CASE_LIMIT_MS;
  const run = async (values: FormValues, o: { hold?: HoldUntil; twice?: boolean }): Promise<CaseOutcome | null> => {
    const ctxs: BrowserContext[] = [];
    try {
      return await within(caseLimit, `sending "${c.name}" together`, async () => {
        const opened = await reopen(loc, opts, false, ctxs);
        if ('missing' in opened) return null;
        const r = await runFormCase(opened.page, opened.form, values, { send: true, ...UPLOADS, ...o });
        ledger(report, o.twice ? 'Pressed twice' : o.hold ? 'Several users at once' : 'The same entry again', r, loc, values, opts.testPhone);
        return r;
      });
    } catch {
      return null;
    } finally {
      for (const x of ctxs) await x.close().catch(() => {});
    }
  };

  // The same entry it saved, once more in a row: does the site refuse a second identical entry?
  const again = await run(sent, {});
  summary.inARow.push(again?.status ?? null);
  // A 429 on the repeat is a rate limit, not the site recognising the same entry.
  const refusedInARow = !!again?.status && again.status >= 400 && again.status < 500 && again.status !== 429;

  // Several sessions at the same moment; a second round only to confirm what the first found.
  let errorRounds = 0;
  let duplicateRounds = 0;
  for (let round = 0; round < TOGETHER_ROUNDS; round++) {
    // A new entry each round, the same one in every session: only one of them should be saved.
    const entry = freshEntry(c.values, loc.form, `t${round + 1}${Math.random().toString(36).slice(2, 6)}`);
    const hold = atOnce(sessions);
    const outcomes = await Promise.all(Array.from({ length: sessions }, () => run(entry, { hold })));
    const sts = outcomes.map((o) => o?.status ?? null);
    summary.atOnce.push(sts);
    // 503 is how many servers say "too many at once" (and 429 is a refusal): a limit, not a failure.
    const errors = sts.filter((x) => x !== null && x >= 500 && x !== 503).length;
    const accepted = sts.filter(saved).length;
    if (errors) errorRounds++;
    if (refusedInARow && accepted >= 2) duplicateRounds++;
    if (!errors && !(refusedInARow && accepted >= 2)) break;
  }
  const last = summary.atOnce.at(-1) ?? [];
  if (errorRounds && firstStatus < 500) {
    out.push({
      ruleId: 'conc-write-errors',
      category: 'functional',
      severity: 'S2',
      oracle: 'product',
      deterministic: false,
      reproductions: errorRounds,
      ...(errorRounds < 2 ? { needsReview: true } : {}),
      title: `${formName}: saving fails when several users send it at once`,
      detail: `Alone the form saved (HTTP ${firstStatus}). Sent by ${sessions} sessions at the same moment, it answered ${list(last)}. Writes that fail only when they arrive together point to a lock, a deadlock or a shared resource that is not safe under parallel use.`,
    });
  }
  if (duplicateRounds) {
    out.push({
      ruleId: 'conc-write-duplicates',
      category: 'functional',
      severity: 'S2',
      oracle: 'product',
      deterministic: false,
      reproductions: duplicateRounds,
      ...(duplicateRounds < 2 ? { needsReview: true } : {}),
      title: `${formName}: the same entry is saved more than once when several users send it at once`,
      detail: `Sent twice in a row, the site refused the same entry the second time (HTTP ${again?.status}). Sent by ${sessions} sessions at the same moment, it saved ${last.filter(saved).length} of them (${list(last)}). The check for an existing entry and the save are not one step, so entries that arrive together all pass the check — a unique constraint or a transaction closes the gap.`,
    });
  }

  // One session pressing send twice quickly, with a new entry.
  const twice = await run(freshEntry(c.values, loc.form, `d${Math.random().toString(36).slice(2, 6)}`), { twice: true });
  summary.doubleClick = twice?.statuses ?? [];
  const bothSaved = summary.doubleClick.filter((x) => x < 400).length >= 2;
  if (bothSaved) {
    const label = loc.form.submitLabel || 'submit';
    out.push({
      ruleId: 'form-double-submit',
      category: 'functional',
      severity: refusedInARow ? 'S2' : 'S3',
      oracle: refusedInARow ? 'product' : 'users-desires',
      deterministic: false,
      reproductions: 1,
      ...(refusedInARow ? { needsReview: true } : { observation: true }),
      title: `${formName}: pressing "${label}" twice quickly saves the entry twice`,
      detail: `A double click on "${label}" sent the form twice, and both were saved (${list(summary.doubleClick)}).${
        refusedInARow ? ` The site refuses the same entry sent twice in a row (HTTP ${again?.status}), so the second save is a duplicate it does not mean to keep.` : ''
      } Disable the button while the form is sending, or make saving the same entry twice harmless.`,
    });
  }
  return out;
}

/** The rate-limit probe (opt-in, with the owner's permission): wrong logins with a made-up
 *  account, or reset requests for Proov's own test address, each from a fresh browser, until
 *  the site shows any limit — an HTTP 429, a "too many attempts" message, a CAPTCHA, the form
 *  gone, or answers that slow down sharply. Never a real account, so none can be locked. */
async function probeRateLimit(loc: Located & { form: FoundForm }, kind: 'login' | 'reset', formName: string, report: FormReport, opts: FormTestOptions): Promise<Judgement[]> {
  const attempts = kind === 'login' ? RATE_PROBE.login : RATE_PROBE.reset;
  const tag = Math.random().toString(36).slice(2, 8);
  const values: FormValues = {};
  for (const f of loc.form.fields) {
    if (f.type === 'password') values[f.key] = `Proov-${tag}-not-a-password`;
    else if (f.type === 'checkbox') values[f.key] = false;
    else if (f.type === 'email' || /mail/i.test(`${f.name} ${f.label}`)) values[f.key] = kind === 'login' ? `proov-limit-${tag}@proovqa.com` : opts.email;
    else if (['text', 'tel', ''].includes(f.type)) values[f.key] = `proov-limit-${tag}`;
  }
  const summary: NonNullable<FormReport['rateLimit']> = { kind, attempts: 0, seconds: 0, statuses: [], protection: null };
  report.rateLimit = summary;
  const t0 = Date.now();
  const times: number[] = [];
  // Set inside the attempt callbacks, which narrowing does not follow.
  let notSent = null as Said | null;
  for (let i = 0; i < attempts && Date.now() - t0 < RATE_PROBE.budgetMs && !summary.protection && !notSent; i++) {
    const ctxs: BrowserContext[] = [];
    try {
      // Each attempt gets what is left of the probe's time, so the whole check keeps its budget.
      const left = RATE_PROBE.budgetMs - (Date.now() - t0);
      await within(Math.min(opts.caseLimitMs ?? CASE_LIMIT_MS, left), `attempt ${i + 1}`, async () => {
        // Opening a dialog writes nothing unless the owner allowed sending forms.
        const opened = await reopen(loc, opts, !opts.submit, ctxs);
        if ('missing' in opened) {
          summary.protection = `after ${i} attempt(s) the form was no longer shown (${opened.missing})`;
          return;
        }
        if (opened.form.hasCaptcha || (await opened.page.locator(CAPTCHA_ON_PAGE).count()) > 0) {
          summary.protection = `after ${i} attempt(s) a CAPTCHA appeared`;
          return;
        }
        const o = await runFormCase(opened.page, opened.form, values, { send: true });
        // Only an attempt that reached the site and was answered counts: a form the browser would
        // not send (a pattern, a required box) or a server that never answered proves nothing.
        if (!o.attempted || o.stopped || o.status === undefined) {
          notSent = o.attempted
            ? { en: 'the site did not answer the attempt', ar: 'لم يُجب الموقع على المحاولة' }
            : { en: 'the browser would not send the form with a made-up account', ar: 'رفض المتصفح إرسال النموذج بحساب مختلق' };
          return;
        }
        summary.attempts++;
        summary.statuses.push(o.status ?? null);
        if (o.answerMs !== undefined) times.push(o.answerMs);
        const said = o.messages.find((m) => TOO_MANY.test(m));
        if (o.status === 429) summary.protection = `attempt ${i + 1} was refused with HTTP 429`;
        else if (said) summary.protection = `attempt ${i + 1} was answered "${said.slice(0, 120)}"`;
        else if ((await opened.page.locator(CAPTCHA_ON_PAGE).count()) > 0) summary.protection = `a CAPTCHA appeared after attempt ${i + 1}`;
        else if (times.length > 3 && o.answerMs !== undefined) {
          const usual = [...times.slice(0, 3)].sort((a, b) => a - b)[1]!;
          if (o.answerMs > Math.max(3000, usual * 3)) summary.protection = `answers slowed from ${(usual / 1000).toFixed(1)} s to ${(o.answerMs / 1000).toFixed(1)} s`;
        }
      });
    } catch (e) {
      const why = (e as Error).message.split('\n')[0];
      addNote(report, { en: `The rate-limit check stopped: ${why}.`, ar: `توقّف فحص حدّ المحاولات: ${why}.` });
      break;
    } finally {
      for (const x of ctxs) await x.close().catch(() => {});
    }
  }
  summary.seconds = Math.round((Date.now() - t0) / 1000);
  if (notSent) addNote(report, { en: `The rate-limit check could not run: ${notSent.en}.`, ar: `تعذّر تشغيل فحص حدّ المحاولات: ${notSent.ar}.` });
  if (summary.protection || summary.attempts < attempts) return [];
  const answered = summary.statuses.filter((x): x is number => x !== null);
  const slowest = times.length ? Math.max(...times) / 1000 : 0;
  return [
    {
      ruleId: kind === 'login' ? 'sec-no-login-rate-limit' : 'sec-no-reset-rate-limit',
      category: 'security',
      severity: 'S3',
      oracle: 'standards',
      deterministic: true,
      title: kind === 'login' ? `${formName}: no limit on wrong login attempts` : `${formName}: no limit on password-reset requests`,
      detail: `${attempts} ${kind === 'login' ? 'wrong logins with a made-up account' : 'reset requests for one address'} in ${summary.seconds} s, each from a fresh browser: every one was answered as usual (${[...new Set(answered)].map((x) => `HTTP ${x}`).join(', ') || 'no answer code'}; slowest ${slowest.toFixed(1)} s), with no "too many attempts" message, no CAPTCHA and no slowdown. ${
        kind === 'login' ? 'Someone guessing passwords is not slowed down — limit attempts per account and per address (OWASP ASVS 2.2.1).' : 'Anyone can flood an inbox with reset emails — limit requests per address and per sender.'
      }`,
    },
  ];
}

async function discover(targets: FormTarget[], opts: FormTestOptions, notes: string[]): Promise<(Located & { form: FoundForm })[]> {
  const seen = new Set<string>();
  const out: (Located & { form: FoundForm })[] = [];
  for (const t of targets) {
    if (out.length >= opts.maxForms) break;
    const ctxs: BrowserContext[] = [];
    const found: (Located & { form: FoundForm })[] = [];
    try {
      await within(opts.pageLimitMs ?? PAGE_LIMIT_MS, 'looking for its forms', async () => {
        const { page, ended, offSite } = await load(t, opts, ctxs);
        if (ended) {
          notes.push(`Forms on ${t.url} were not tested: the site logged the "${t.role}" test account out and Proov could not log in again.`);
          return;
        }
        if (offSite) {
          notes.push(`Forms on ${t.url} were not tested: the page moved to ${offSite}, which is not this site — Proov types and sends nothing there.`);
          return;
        }
        const before = await findForms(page);
        for (const form of before) found.push({ target: t, signature: form.signature, form });
        // Forms that only open in a dialog or a page of their own: "Add customer", "New quote", "إضافة".
        const labels = new Set<string>();
        for (const b of await opener(page, OPENS_FORM).all()) {
          const label = ((await b.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
          if (label && !labelRisk(label)) labels.add(label);
        }
        const onPage = new Set(before.map((f) => f.signature));
        for (const label of [...labels].slice(0, MAX_OPENERS)) {
          const loc: Located = { target: t, signature: '', openedWith: label };
          const fresh = await load(t, opts, ctxs);
          if (fresh.ended || fresh.offSite) continue;
          await openDialog(fresh.page, label, !opts.submit);
          for (const form of await findForms(fresh.page)) if (!onPage.has(form.signature)) found.push({ ...loc, signature: form.signature, form });
        }
      });
    } catch (e) {
      const why = (e as Error).message.split('\n')[0];
      if (why?.startsWith('the page stopped responding')) notes.push(`Forms on ${t.url} were not tested: ${why}.`);
      console.warn(`[forms] could not look for forms on ${t.url}: ${why}`);
    } finally {
      for (const c of ctxs) await c.close().catch(() => {});
    }
    // What was found before the page ran out of time is kept: each form is opened afresh for every case.
    for (const f of found) {
      if (seen.has(f.signature)) continue;
      seen.add(f.signature);
      out.push(f);
    }
  }
  return out.slice(0, opts.maxForms);
}

/** By its route: the same form on /contacts/1/edit and /contacts/2/edit is one issue, not two. */
export const titleOf = (form: FoundForm, url: string) => `Form "${form.submitLabel || form.kind}" on ${routePattern(url)}`;

/** Test every distinct form on the targets. Returns the report per form and the candidates. */
/** The cases whose saved entries may be read back (their text carries the entry's tag), best
 *  first: one read-back per form — the Arabic, emoji and quotes entry proves both that it was
 *  saved and that its text survived; the complete entry stands in when the form has no such case. */
const READ_BACK = ['Arabic, emoji and quotes', 'Complete, correct entry'];

const pageTexts = inPage((): { status: number; json: boolean; texts: string[] } => ({
  // responseStatus: Chromium 109+ (not yet in TypeScript's DOM types); 0 where a browser lacks it.
  status: (performance.getEntriesByType('navigation')[0] as (PerformanceEntry & { responseStatus?: number }) | undefined)?.responseStatus ?? 0,
  json: /json/.test(document.contentType),
  texts: [document.body?.innerText ?? '', ...Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')).map((e) => e.value)],
}));

/** One place read in a fresh context, through the browser (so the context's guards apply): a JSON
 *  answer's strings, or the page's text and the values its fields hold (an edit page). */
async function readPlace(target: FormTarget, url: string, own: boolean, opts: FormTestOptions, ctxs: BrowserContext[]): Promise<Place> {
  const where = own ? `the new entry's address ${url}` : `the form's page ${url}`;
  const { page, ended, offSite } = await load({ ...target, url }, opts, ctxs);
  if (ended) return { where, own, texts: null, why: 'the test account was logged out' };
  if (offSite) return { where, own, texts: null, why: `it moved to ${offSite}` };
  const read = await page.evaluate(pageTexts);
  if (read.status >= 400) return { where, own, texts: null, why: `HTTP ${read.status}` };
  if (!read.json) return { where, own, texts: read.texts, fields: read.texts.slice(1) };
  try {
    return { where, own, texts: stringsOf(JSON.parse(read.texts[0] ?? '')) };
  } catch {
    return { where, own, texts: read.texts };
  }
}

/** The text fields of an entry that carry its tag (emails are left out: sites show them changed in case). */
function taggedTexts(values: FormValues, tag: string): string[] {
  const tags = tagForms(tag);
  return Object.values(values).filter((v): v is string => typeof v === 'string' && !/^[^@\s]+@[^@\s]+$/.test(v) && tags.some((g) => v.includes(g)));
}

/** The values typed into fields that do not carry the tag: a phone, a number, a plain word. */
function otherValues(values: FormValues, form: FoundForm, tag: string): { label: string; value: string }[] {
  const tags = tagForms(tag);
  return form.fields.flatMap((f) => {
    const value = values[f.key];
    if (typeof value !== 'string' || !value.trim() || f.tag === 'select' || !['text', 'tel', 'number', 'email', 'url', 'textarea'].includes(f.type) || tags.some((g) => value.includes(g))) return [];
    return [{ label: f.label || f.name, value }];
  });
}

/** Step 7: the saved entry, read back where the site shows it. A missing entry at its own address
 *  is read once more a few seconds later (a site that saves in the background) before it counts. */
async function readBackEntry(loc: Located, sent: Sent, resource: string | undefined, named: boolean, formName: string, opts: FormTestOptions): Promise<{ note: Said; nowhere?: true; judgement?: Judgement ; failed?: true}> {
  const ctxs: BrowserContext[] = [];
  try {
    return await within(opts.caseLimitMs ?? CASE_LIMIT_MS, 'reading the saved entry back', async () => {
      const places: Place[] = [];
      // Places in order; the first that shows the entry's tag ends the looking.
      const tags = tagForms(sent.tag);
      for (const p of placesFor(resource, named, loc.target.url)) {
        const place = await readPlace(loc.target, p.url, p.own, opts, ctxs);
        places.push(place);
        if (place.texts?.some((t) => tags.some((g) => t.includes(g)))) break;
      }
      const first = judgeReadBack(sent, places, formName);
      if (first.judgement?.ruleId !== 'form-saved-not-found') return first;
      await new Promise((r) => setTimeout(r, 3000));
      const own = places.find((p) => p.own)!;
      const again = judgeReadBack(sent, [await readPlace(loc.target, resource!, true, opts, ctxs)], formName);
      if (again.judgement?.ruleId !== 'form-saved-not-found') return { note: entryNote(sent.caseName, 'late', own.where) };
      return { ...first, judgement: { ...first.judgement, reproductions: 2 } };
    });
  } catch (e) {
    return { note: entryNote(sent.caseName, 'failed', (e as Error).message.split('\n')[0] ?? ''), failed: true };
  } finally {
    for (const x of ctxs) await x.close().catch(() => {});
  }
}

export async function testForms(
  targets: FormTarget[],
  opts: FormTestOptions,
): Promise<{ reports: FormReport[]; candidates: { candidate: DetectorCandidate; target: FormTarget }[]; notes: string[] }> {
  const notes: string[] = [];
  const found = await discover(targets, opts, notes);
  const reports: FormReport[] = [];
  const candidates: { candidate: DetectorCandidate; target: FormTarget }[] = [];
  let done = 0;
  // At most three forms get the several-users test, two login forms and one reset form the rate-limit probe.
  let together = 0;
  let loginProbes = 0;
  let resetProbes = 0;
  for (const loc of found) {
    const form = loc.form;
    const formName = titleOf(form, loc.target.url);
    const report: FormReport = {
      pageUrl: loc.target.url,
      ...(loc.target.role ? { role: loc.target.role } : {}),
      kind: form.kind,
      submitLabel: form.submitLabel,
      ...(loc.openedWith ? { openedWith: loc.openedWith } : {}),
      fields: form.fields.map((f) => ({ label: fieldName(f), type: f.type, required: f.required })),
      tested: false,
      cases: [],
      created: 0,
      records: [],
    };
    reports.push(report);
    const skip = skipReason(form);
    if (skip) {
      addNote(report, skip);
      // A login form is never sent with a real account; the rate-limit probe uses a made-up one.
      if (opts.rateLimits && form.kind === 'login' && loginProbes < 2) {
        const refused = probeRefusal(loc, 'login');
        if (refused) addNote(report, { en: `The rate-limit check did not run: ${refused.en}.`, ar: `لم يعمل فحص حدّ المحاولات: ${refused.ar}.` });
        else if (form.hasCaptcha) report.rateLimit = { kind: 'login', attempts: 0, seconds: 0, statuses: [], protection: 'the form has a CAPTCHA' };
        else {
          loginProbes++;
          for (const j of await probeRateLimit(loc, 'login', formName, report, opts)) candidates.push({ target: loc.target, candidate: { detector: 'forms-live', locator: `${formName} — rate limit`, ...j } as DetectorCandidate });
        }
      }
      opts.onProgress?.(++done, found.length);
      continue;
    }
    report.tested = true;
    const mayNotSend = noSendReason(form);
    const canSend = opts.submit && !mayNotSend;
    if (mayNotSend) addNote(report, mayNotSend);
    else if (!opts.submit && form.kind !== 'search')
      addNote(
        report,
        opts.heldBecause
          ? { en: `Checked without sending: nothing reached the site, as ${opts.heldBecause.en}.`, ar: `فُحص دون إرسال: لم يصل شيء إلى الموقع، لأن ${opts.heldBecause.ar}.` }
          : {
              en: 'Checked without sending: nothing reached the site. Turn on "Submit forms with test data" to test what the server accepts.',
              ar: 'فُحص دون إرسال: لم يصل شيء إلى الموقع. فعّل "إرسال النماذج ببيانات اختبار" لاختبار ما يقبله الخادم.',
            },
      );
    const noValue = noTestValue(form, opts.email, opts.testPhone);
    if (noValue.length) {
      const phone = noValue.some((f) => f.type === 'tel' || /phone|mobile|whatsapp|جوال|هاتف/i.test(`${f.name} ${f.label}`));
      const names = noValue.map(fieldName).join(', ');
      addNote(report, {
        en: `No test value fits ${names}${phone ? ' (Proov only uses phone numbers reserved for fiction — a made-up one could be a real person’s)' : ''}: only the empty form was tried.`,
        ar: `لا تناسب أي قيمة اختبار ${names}${phone ? ' (يستخدم Proov فقط أرقام هواتف مخصّصة للخيال — فالرقم المختلق قد يكون لشخص حقيقي)' : ''}: جُرّب النموذج فارغاً فقط.`,
      });
    }
    const stopAt = Date.now() + (opts.formBudgetMs ?? 90_000);
    let probes = 0;
    let frozen = false;
    let caseNo = 0;
    let sentCorrect: FormValues | undefined;
    /** The correct entry as it ran on a computer: the phone check compares with it. */
    let correctRun = null as { values: FormValues; o: CaseOutcome } | null;
    /** Entries saved by the cases whose text is read back afterwards (step 7). */
    const saves: { sent: Sent; resource?: string; named: boolean }[] = [];
    for (const c of casesFor(form, opts.email, opts.testPhone)) {
      if (Date.now() > stopAt) {
        addNote(report, { en: `The time for this form ran out; ${c.name} and later cases were not run.`, ar: `انتهى الوقت المخصّص لهذا النموذج؛ لم تُشغَّل الحالة "${arabicCaseName(c.name) ?? c.name}" وما بعدها.` });
        break;
      }
      const isLast = c.name === 'Complete, correct entry';
      // Sent cases each get an entry the site has not seen (a tag in the email and the test
      // text): a form that refuses a repeated email would otherwise refuse every case after the
      // first one it saved — and the correct entry would look refused.
      const tag = `c${++caseNo}${Math.random().toString(36).slice(2, 5)}`;
      const values = canSend ? freshEntry(c.values, form, tag) : c.values;
      if (isLast) sentCorrect = values;
      // Correct entries go to the server with permission; wrong ones only as a probe, after the
      // page let them out, and at most twice per form.
      const sendFirst = canSend && c.expected === 'accepted';
      const t0 = Date.now();
      const ctxs: BrowserContext[] = [];
      // A bug or doubtful case keeps the screen with what was entered (the Forms tab and the
      // finding); it is stored after the case, so slow storage never counts against the case's time.
      let caseShot = null as { row: FormCaseResult; body: Uint8Array } | null;
      let formShot = null as Uint8Array | null;
      try {
        await within(opts.caseLimitMs ?? CASE_LIMIT_MS, `the case "${c.name}"`, async () => {
          const opened = await reopen(loc, opts, !opts.submit, ctxs);
          if ('missing' in opened) {
            report.cases.push({ name: c.name, entered: c.entered, expected: c.expected, result: 'review', detail: opened.missing, sent: false, ms: Date.now() - t0 });
            return;
          }
          const hide = opts.testPhone ? { hide: [opts.testPhone] } : {};
          let o = await runFormCase(opened.page, opened.form, values, { send: sendFirst, shot: isLast, evidence: true, ...UPLOADS, ...hide });
          let sent = sendFirst && o.attempted && !o.stopped;
          if (c.probe && canSend && o.attempted && o.stopped && probes < 2) {
            // The page let a wrong entry out: send it once to see what the server does with it.
            probes++;
            await opened.page.close().catch(() => {});
            const again = await reopen(loc, opts, false, ctxs);
            if ('page' in again) {
              o = await runFormCase(again.page, again.form, values, { send: true, evidence: true, ...UPLOADS, ...hide });
              sent = o.attempted && !o.stopped;
            }
          }
          const whyNotSent = !opts.submit ? (opts.heldBecause ? opts.heldBecause.en : 'sending was off — turn on "Submit forms with test data" to check') : mayNotSend ? 'this kind of form is never sent' : 'two wrong entries were already sent for this form';
          let j = judge(c, o, opened.form, formName, whyNotSent);
          // Client-side failures are confirmed once more before they are reported.
          if (j.result === 'bug' && !sent && j.candidate && !j.candidate.deterministic) {
            const retry = await reopen(loc, opts, !opts.submit, ctxs);
            if ('page' in retry) {
              const o2 = await runFormCase(retry.page, retry.form, values, { send: false, ...UPLOADS });
              const j2 = judge(c, o2, retry.form, formName, whyNotSent);
              if (j2.result !== 'bug') j = { result: 'review', detail: `${j.detail} (Not repeated on a second try.)` };
            }
          }
          const row: FormCaseResult = { name: c.name, entered: c.entered, expected: c.expected, result: j.result, detail: j.detail, sent, ...(o.status !== undefined ? { status: o.status } : {}), ms: Date.now() - t0 };
          report.cases.push(row);
          if (j.result !== 'ok' && o.evidence) caseShot = { row, body: o.evidence };
          const saved = sent && o.status !== undefined && o.status < 400 && (c.expected === 'accepted' || j.result !== 'ok');
          if (saved) {
            report.created++;
            const r = o.record;
            const resource = r ? resourceOf(r) : undefined;
            report.records!.push({ case: c.name, method: r?.method ?? 'POST', url: r?.url ?? loc.target.url, status: o.status!, ...(resource ? { resource } : {}), marker: markerOf(values, opts.testPhone) });
            const texts = taggedTexts(values, tag);
            if (form.kind === 'data' && READ_BACK.includes(c.name) && texts.length) saves.push({ sent: { caseName: c.name, tag, texts, others: otherValues(values, form, tag) }, named: !!r?.location, ...(resource ? { resource } : {}) });
          }
          if (isLast && o.shot) formShot = o.shot;
          if (isLast) correctRun = { values, o };
          if (j.candidate) candidates.push({ target: loc.target, candidate: { detector: 'forms-live', locator: `${formName} — ${c.name}`, ...j.candidate, ...(o.evidence ? { shot: o.evidence } : {}) } as DetectorCandidate });
        });
        if (formShot) {
          const key = await opts.saveShot(`${reports.length - 1}`, formShot);
          if (key) report.shotKey = key;
        }
        if (caseShot) {
          const { row, body } = caseShot;
          const key = await opts.saveShot(`${reports.length - 1}-${report.cases.indexOf(row)}`, body);
          if (key) row.shotKey = key;
        }
      } catch (e) {
        const why = (e as Error).message.split('\n')[0] ?? '';
        report.cases.push({ name: c.name, entered: c.entered, expected: c.expected, result: 'review', detail: `The case could not run: ${why}`, sent: false, ms: Date.now() - t0 });
        // A page that stopped responding does so for every case: the rest of this form waits for nothing.
        if (why.startsWith('the page stopped responding')) frozen = true;
      } finally {
        for (const x of ctxs) await x.close().catch(() => {});
      }
      if (frozen) {
        addNote(report, { en: `The page stopped responding during "${c.name}", so the later cases were not run.`, ar: `توقّفت الصفحة عن الاستجابة أثناء "${arabicCaseName(c.name) ?? c.name}"، فلم تُشغَّل الحالات التالية.` });
        break;
      }
    }
    // Step 7: the saved entries, read back.
    // An entry found nowhere may have been overwritten by the next case (an edit form): the next one is tried.
    const inOrder = READ_BACK.flatMap((name) => saves.filter((x) => x.sent.caseName === name));
    for (const [i, s] of (frozen ? [] : inOrder).entries()) {
      const rb = await readBackEntry(loc, s.sent, s.resource, s.named, formName, opts);
      if (rb.nowhere && i < inOrder.length - 1) continue;
      addNote(report, rb.note);
      if (!rb.nowhere && !rb.failed) report.readBack = (report.readBack ?? 0) + 1;
      if (rb.judgement) candidates.push({ target: loc.target, candidate: { detector: 'forms-live', locator: `${formName} — ${s.sent.caseName}, read back`, ...rb.judgement } as DetectorCandidate });
      break;
    }
    // On a phone: the on-screen keyboard over each field, and the correct entry once more.
    if (opts.phone !== false && correctRun && form.kind !== 'search' && !frozen) {
      if (Date.now() > stopAt) addNote(report, { en: 'The phone check of this form did not run: the time for this form ran out.', ar: 'لم يُشغَّل فحص هذا النموذج على الهاتف: انتهى الوقت المخصّص له.' });
      else for (const j of await checkOnPhone(loc, form, formName, correctRun, report, opts)) candidates.push({ target: loc.target, candidate: { detector: 'forms-live', locator: `${formName} — on a phone`, ...j } as DetectorCandidate });
    }
    // After the cases: several users writing at once, and the reset form's rate limit (both opt-in).
    const correct = report.cases.find((x) => x.name === 'Complete, correct entry');
    const correctCase = casesFor(form, opts.email, opts.testPhone).find((x) => x.name === 'Complete, correct entry');
    const reset = isResetForm(form);
    if ((opts.together ?? 0) > 1 && canSend && form.kind === 'data' && !reset && !frozen && together < 3 && correctCase && sentCorrect && correct?.sent && saved(correct.status)) {
      together++;
      for (const j of await writeTogether(loc, correctCase, sentCorrect, formName, correct.status, report, opts)) candidates.push({ target: loc.target, candidate: { detector: 'forms-live', locator: `${formName} — several users at once`, ...j } as DetectorCandidate });
    }
    const resetRefused = reset ? probeRefusal(loc, 'reset') : null;
    if (opts.rateLimits && resetRefused) addNote(report, { en: `The rate-limit check did not run: ${resetRefused.en}.`, ar: `لم يعمل فحص حدّ المحاولات: ${resetRefused.ar}.` });
    if (opts.rateLimits && reset && !resetRefused && !form.hasCaptcha && !frozen && resetProbes < 1) {
      resetProbes++;
      for (const j of await probeRateLimit(loc, 'reset', formName, report, opts)) candidates.push({ target: loc.target, candidate: { detector: 'forms-live', locator: `${formName} — rate limit`, ...j } as DetectorCandidate });
    }
    opts.onProgress?.(++done, found.length);
  }
  const reported = { reports, candidates, notes };
  return opts.testPhone ? withoutNumber(reported, opts.testPhone) : reported;
}

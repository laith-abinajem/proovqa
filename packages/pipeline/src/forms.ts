// Form testing (scan step 4c): every distinct form on the key pages — public and logged in —
// tested case by case like a QA engineer would:
//   1. Empty form                       → must be stopped, required fields marked
//   2. Only the required fields         → must be accepted (optional means optional)
//   3. Spaces only in required fields   → should be stopped
//   4. One wrong value at a time        → must be stopped (bad email, letters in a number, out of
//                                          range, too short, wrong pattern …) — from the input engine
//   5. Arabic, emoji and quotes         → must be accepted and survive the round trip
//   6. A complete, correct entry        → must be accepted, and the server must save it
// Without permission ("Submit forms with test data" off) nothing a form sends leaves the browser
// (to the site, a form service or anywhere else): Proov stops it there, which still shows
// whether the page itself let the data out.
// With permission, the correct entries go to the server, and up to two wrong entries the page
// let out are sent to see whether the server rejects them. Login, payment and account forms,
// forms with a CAPTCHA and delete / cancel actions are never submitted.

import { findForms, OPENS_FORM, runFormCase, type BrowserSession, type CaseOutcome, type FormField, type FormKind, type FormValues, type FoundForm } from '@proov/browser';
import type { DetectorCandidate } from '@proov/detectors';
import { buildInputs } from '@proov/inputs';
import { endsSession, isDestructive } from '@proov/safety';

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
  /** Why it was not tested, or why nothing was sent. */
  note?: string;
  cases: FormCaseResult[];
  /** Screenshot after the correct entry (object-store key). */
  shotKey?: string;
  /** Entries that reached the server and were accepted: test records the site now holds. */
  created: number;
  /** The ledger of those records, for cleanup. */
  records?: CreatedRecord[];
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

/** The entered values that identify a record as a Proov test: the plain test tokens first
 *  ("Proov Test", "[QA TEST" — they survive any escaping), then what was typed. */
export function markerOf(values: FormValues): string[] {
  const texts = Object.values(values).filter((v): v is string => typeof v === 'string' && v.trim().length >= 4);
  const tokens = ['Proov Test', '[QA TEST'].filter((t) => texts.some((v) => v.includes(t)));
  return [...new Set([...tokens, ...texts])].slice(0, 4);
}

export interface FormTarget {
  url: string;
  role?: string;
}

export interface FormTestOptions {
  /** Let correct entries (and up to two wrong ones the page let out) reach the server. */
  submit: boolean;
  /** Email address for test entries (the site's Proov inbox when there is one). */
  email: string;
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
  saveShot: (name: string, body: Uint8Array) => Promise<string | null>;
  onProgress?: (done: number, total: number) => void;
}

const TEST = {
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
const TEST_PHONES = ['+12025550123', '2025550123', '202-555-0123', '+1 202 555 0123'];

const matchesPattern = (v: string, f: FormField) => {
  if (!f.pattern) return true;
  try {
    return new RegExp(`^(?:${f.pattern})$`, 'u').test(v);
  } catch {
    return true; // a pattern this engine cannot read: the browser decides
  }
};

/** Fit a value to the field's own length limits and pattern; null when no value fits. */
function fit(value: string, f: FormField, fallbacks: string[] = []): string | null {
  for (const v0 of [value, ...fallbacks]) {
    let v = f.maxLength !== undefined ? v0.slice(0, f.maxLength) : v0;
    if (f.minLength !== undefined && v.length < f.minLength) v = v.padEnd(f.minLength, 'x');
    if (matchesPattern(v, f)) return v;
  }
  return null;
}

/** A reserved fictional number the field takes as it is, or null. */
const testPhone = (f: FormField) =>
  TEST_PHONES.find((v) => (f.maxLength === undefined || v.length <= f.maxLength) && (f.minLength === undefined || v.length >= f.minLength) && matchesPattern(v, f)) ?? null;

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** A realistic, clearly-test value for a field, or null when it should stay empty. */
export function validValue(f: FormField, email: string, now = new Date()): string | boolean | null {
  const hint = `${f.name} ${f.label} ${f.autocomplete ?? ''}`.toLowerCase();
  switch (f.type) {
    case 'checkbox':
      return f.required ? true : null;
    case 'radio':
    case 'select':
      return f.options?.[0] ?? null;
    case 'email':
      return email;
    case 'tel':
      return testPhone(f);
    case 'url':
      return TEST.url;
    case 'number':
    case 'range': {
      const lo = f.min ?? (f.max !== undefined ? Math.min(1, f.max) : 1);
      const hi = f.max ?? lo + 10;
      return String(Math.round((lo + Math.min(hi, lo + 10)) / 2));
    }
    case 'date':
      return iso(new Date(now.getTime() + 7 * 86_400_000));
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
      return fit(TEST.message, f, ['Proov test message']);
    default:
      if (/e-?mail|بريد/.test(hint)) return email;
      if (/phone|mobile|tel|whatsapp|جوال|هاتف/.test(hint)) return testPhone(f);
      if (/first|given/.test(hint)) return fit(TEST.first, f);
      if (/last|family|surname/.test(hint)) return fit(TEST.last, f);
      if (/company|business|organi[sz]ation|شركة/.test(hint)) return fit(TEST.company, f);
      if (/city|town|مدينة/.test(hint)) return fit(TEST.city, f);
      if (/zip|postal|postcode/.test(hint)) return fit(TEST.zip, f, ['12345']);
      if (/address|street|عنوان/.test(hint)) return fit(TEST.address, f);
      if (/url|website/.test(hint)) return TEST.url;
      if (/price|amount|qty|quantity|count|age|year/.test(hint)) return fit('1', f, ['10', '2026']);
      return fit(TEST.full, f, ['ProovTest', 'Proov123', '12345']);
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
export function noTestValue(form: FoundForm, email: string): FormField[] {
  return form.fields.filter((f) => f.required && validValue(f, email) === null);
}

/** The cases for one form, in the order a person would try them. */
export function casesFor(form: FoundForm, email: string): CaseSpec[] {
  const valid: FormValues = Object.fromEntries(form.fields.map((f) => [f.key, validValue(f, email)]));
  const required = form.fields.filter((f) => f.required);
  const optional = form.fields.filter((f) => !f.required && valid[f.key] !== null);
  const out: CaseSpec[] = [];
  if (form.kind === 'search') {
    const q = form.fields.find(isText);
    if (q) {
      out.push({ name: 'Search for a word', entered: `${fieldName(q)}: test`, expected: 'accepted', values: { [q.key]: 'test' } });
      out.push({ name: 'Arabic, emoji and quotes', entered: `${fieldName(q)}: ${TEST.mixed}`, expected: 'accepted', values: { [q.key]: TEST.mixed } });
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
  // Free-text fields only: spaces in an email or phone field would be stopped by the format check
  // and hide whether the page accepts a name made of spaces.
  const requiredText = required.filter((f) => isText(f) && !['email', 'tel', 'url', 'password'].includes(f.type));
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
    if (f.pattern) inputs.push({ value: '!!', class: 'wrong-format', expect: 'reject', note: `does not match the pattern ${f.pattern}` });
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
  const texts = form.fields.filter((f) => isText(f) && f.type !== 'email' && f.type !== 'tel' && f.type !== 'url' && f.type !== 'password' && valid[f.key] !== null && !f.pattern);
  if (texts.length) {
    out.push({
      name: 'Arabic, emoji and quotes',
      entered: `${texts.map(fieldName).join(', ')}: ${TEST.mixed}`,
      expected: 'accepted',
      values: { ...valid, ...Object.fromEntries(texts.map((f) => [f.key, fit(TEST.mixed, f) ?? valid[f.key]!])) },
    });
  }
  out.push({ name: 'Complete, correct entry', entered: 'every field filled with test data', expected: 'accepted', values: valid });
  return out;
}

/** Why a form may not be sent, or null when it may (with permission). */
function noSendReason(form: FoundForm): string | null {
  if (form.kind === 'account') return 'Account forms (sign-up, password changes) are checked without sending — Proov never creates accounts or changes passwords.';
  if (form.hasCaptcha) return 'The form has a CAPTCHA: checked without sending (Proov never solves CAPTCHAs).';
  return null;
}

/** Why a form is not tested at all, or null. */
function skipReason(form: FoundForm): string | null {
  if (form.kind === 'login') return 'Login form — tested through the site’s test logins, never with made-up passwords (accounts may lock).';
  if (form.kind === 'payment') return 'Payment form — never filled.';
  if (isDestructive(form.submitLabel) || endsSession(form.submitLabel)) return `"${form.submitLabel}" deletes, cancels or logs out — never pressed.`;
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
    if (o.invalid.length || o.messages.some((m) => /invalid|required|error|wrong|must|غير صالح|مطلوب|خطأ/i.test(m))) {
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
async function load(t: FormTarget, opts: FormTestOptions, ctxs: BrowserContext[]): Promise<{ page: Page; ended: boolean }> {
  for (let renewed = false; ; renewed = true) {
    const ctx = await opts.contextFor(t);
    ctxs.push(ctx);
    const page = await ctx.newPage();
    page.on('dialog', (d) => void d.dismiss().catch(() => {}));
    await page.goto(t.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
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
  await page.route('**/*', guard);
  await page.getByRole('button', { name: label, exact: true }).first().click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(800);
  await page.unroute('**/*', guard).catch(() => {});
}

/** Load the page (and open the dialog) fresh, and find the form again. */
async function reopen(loc: Located, opts: FormTestOptions, block: boolean, ctxs: BrowserContext[]): Promise<{ page: Page; form: FoundForm } | { missing: string }> {
  const { page, ended } = await load(loc.target, opts, ctxs);
  if (ended) return { missing: LOGGED_OUT };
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

async function discover(targets: FormTarget[], opts: FormTestOptions, notes: string[]): Promise<(Located & { form: FoundForm })[]> {
  const seen = new Set<string>();
  const out: (Located & { form: FoundForm })[] = [];
  for (const t of targets) {
    if (out.length >= opts.maxForms) break;
    const ctxs: BrowserContext[] = [];
    try {
      // Forms are collected here and kept only when the whole page was searched in time.
      const pageForms = await within(opts.pageLimitMs ?? PAGE_LIMIT_MS, 'looking for its forms', async () => {
        const found: (Located & { form: FoundForm })[] = [];
        const { page, ended } = await load(t, opts, ctxs);
        if (ended) {
          notes.push(`Forms on ${t.url} were not tested: the site logged the "${t.role}" test account out and Proov could not log in again.`);
          return found;
        }
        for (const form of await findForms(page)) found.push({ target: t, signature: form.signature, form });
        // Forms that only open in a dialog: "Add customer", "New quote", "إضافة".
        const openers = await page.getByRole('button', { name: OPENS_FORM }).all();
        for (const b of openers.slice(0, 2)) {
          const label = ((await b.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
          if (!label || isDestructive(label) || endsSession(label)) continue;
          const loc: Located = { target: t, signature: '', openedWith: label };
          const before = new Set((await findForms(page)).map((f) => f.signature));
          const fresh = await load(t, opts, ctxs);
          if (fresh.ended) continue;
          await openDialog(fresh.page, label, !opts.submit);
          for (const form of await findForms(fresh.page)) if (!before.has(form.signature)) found.push({ ...loc, signature: form.signature, form });
        }
        return found;
      });
      for (const f of pageForms) {
        if (seen.has(f.signature)) continue;
        seen.add(f.signature);
        out.push(f);
      }
    } catch (e) {
      const why = (e as Error).message.split('\n')[0];
      if (why?.startsWith('the page stopped responding')) notes.push(`Forms on ${t.url} were not tested: ${why}.`);
      console.warn(`[forms] could not look for forms on ${t.url}: ${why}`);
    } finally {
      for (const c of ctxs) await c.close().catch(() => {});
    }
  }
  return out.slice(0, opts.maxForms);
}

const titleOf = (form: FoundForm, url: string) => {
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    /* keep the address */
  }
  return `Form "${form.submitLabel || form.kind}" on ${path}`;
};

/** Test every distinct form on the targets. Returns the report per form and the candidates. */
export async function testForms(
  targets: FormTarget[],
  opts: FormTestOptions,
): Promise<{ reports: FormReport[]; candidates: { candidate: DetectorCandidate; target: FormTarget }[]; notes: string[] }> {
  const notes: string[] = [];
  const found = await discover(targets, opts, notes);
  const reports: FormReport[] = [];
  const candidates: { candidate: DetectorCandidate; target: FormTarget }[] = [];
  let done = 0;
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
      report.note = skip;
      opts.onProgress?.(++done, found.length);
      continue;
    }
    report.tested = true;
    const mayNotSend = noSendReason(form);
    const canSend = opts.submit && !mayNotSend;
    if (mayNotSend) report.note = mayNotSend;
    else if (!opts.submit && form.kind !== 'search') report.note = 'Checked without sending: nothing reached the site. Turn on "Submit forms with test data" to test what the server accepts.';
    const noValue = noTestValue(form, opts.email);
    if (noValue.length) {
      const phone = noValue.some((f) => f.type === 'tel' || /phone|mobile|whatsapp|جوال|هاتف/i.test(`${f.name} ${f.label}`));
      report.note = `${report.note ? `${report.note} ` : ''}No test value fits ${noValue.map(fieldName).join(', ')}${phone ? ' (Proov only uses phone numbers reserved for fiction — a made-up one could be a real person’s)' : ''}: only the empty form was tried.`;
    }
    const stopAt = Date.now() + (opts.formBudgetMs ?? 90_000);
    let probes = 0;
    let frozen = false;
    for (const c of casesFor(form, opts.email)) {
      if (Date.now() > stopAt) {
        report.note = `${report.note ? `${report.note} ` : ''}The time for this form ran out; ${c.name} and later cases were not run.`;
        break;
      }
      const isLast = c.name === 'Complete, correct entry';
      // Correct entries go to the server with permission; wrong ones only as a probe, after the
      // page let them out, and at most twice per form.
      const sendFirst = canSend && c.expected === 'accepted';
      const t0 = Date.now();
      const ctxs: BrowserContext[] = [];
      try {
        await within(opts.caseLimitMs ?? CASE_LIMIT_MS, `the case "${c.name}"`, async () => {
          const opened = await reopen(loc, opts, !opts.submit, ctxs);
          if ('missing' in opened) {
            report.cases.push({ name: c.name, entered: c.entered, expected: c.expected, result: 'review', detail: opened.missing, sent: false, ms: Date.now() - t0 });
            return;
          }
          let o = await runFormCase(opened.page, opened.form, c.values, { send: sendFirst, shot: isLast, ...UPLOADS });
          let sent = sendFirst && o.attempted && !o.stopped;
          if (c.probe && canSend && o.attempted && o.stopped && probes < 2) {
            // The page let a wrong entry out: send it once to see what the server does with it.
            probes++;
            await opened.page.close().catch(() => {});
            const again = await reopen(loc, opts, false, ctxs);
            if ('page' in again) {
              o = await runFormCase(again.page, again.form, c.values, { send: true, ...UPLOADS });
              sent = o.attempted && !o.stopped;
            }
          }
          const whyNotSent = !opts.submit ? 'sending was off — turn on "Submit forms with test data" to check' : mayNotSend ? 'this kind of form is never sent' : 'two wrong entries were already sent for this form';
          let j = judge(c, o, opened.form, formName, whyNotSent);
          // Client-side failures are confirmed once more before they are reported.
          if (j.result === 'bug' && !sent && j.candidate && !j.candidate.deterministic) {
            const retry = await reopen(loc, opts, !opts.submit, ctxs);
            if ('page' in retry) {
              const o2 = await runFormCase(retry.page, retry.form, c.values, { send: false, ...UPLOADS });
              const j2 = judge(c, o2, retry.form, formName, whyNotSent);
              if (j2.result !== 'bug') j = { result: 'review', detail: `${j.detail} (Not repeated on a second try.)` };
            }
          }
          report.cases.push({ name: c.name, entered: c.entered, expected: c.expected, result: j.result, detail: j.detail, sent, ...(o.status !== undefined ? { status: o.status } : {}), ms: Date.now() - t0 });
          const saved = sent && o.status !== undefined && o.status < 400 && (c.expected === 'accepted' || j.result !== 'ok');
          if (saved) {
            report.created++;
            const r = o.record;
            const resource = r ? resourceOf(r) : undefined;
            report.records!.push({ case: c.name, method: r?.method ?? 'POST', url: r?.url ?? loc.target.url, status: o.status!, ...(resource ? { resource } : {}), marker: markerOf(c.values) });
          }
          if (isLast && o.shot) {
            const key = await opts.saveShot(`${reports.length - 1}`, o.shot);
            if (key) report.shotKey = key;
          }
          if (j.candidate) candidates.push({ target: loc.target, candidate: { detector: 'forms-live', locator: `${formName} — ${c.name}`, ...j.candidate } as DetectorCandidate });
        });
      } catch (e) {
        const why = (e as Error).message.split('\n')[0] ?? '';
        report.cases.push({ name: c.name, entered: c.entered, expected: c.expected, result: 'review', detail: `The case could not run: ${why}`, sent: false, ms: Date.now() - t0 });
        // A page that stopped responding does so for every case: the rest of this form waits for nothing.
        if (why.startsWith('the page stopped responding')) frozen = true;
      } finally {
        for (const x of ctxs) await x.close().catch(() => {});
      }
      if (frozen) {
        report.note = `${report.note ? `${report.note} ` : ''}The page stopped responding during "${c.name}", so the later cases were not run.`;
        break;
      }
    }
    opts.onProgress?.(++done, found.length);
  }
  return { reports, candidates, notes };
}

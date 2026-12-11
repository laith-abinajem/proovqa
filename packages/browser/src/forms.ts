// Form testing in the browser: find every form on a page (with or without a <form> tag), and run
// one test case on it — fill the fields, press its submit button, and record what happened:
// did the page let the data go out, what did the server answer, which fields show an error,
// which messages appeared. The cases themselves (what to type, what should happen) are chosen
// by the scan; this module only does and observes.
//
// Safety: while a case runs, every request the form sends to the site is stopped before it
// leaves the browser unless the case is allowed to send (`send`). A stopped request still counts
// as "the page let it go", which is what a validation check needs to know.

import type { Dialog, Frame, Page, Request, Response, Route } from 'playwright';
import { inPage, pageShape } from './in-page.js';
import { interceptedBy } from './phone.js';
import { addRoute } from './safe-route.js';
import { sourceOf, watchErrors } from './script-errors.js';

/** A person sending a form presses OK on its "Are you sure?" (a confirm); any other dialog is closed. */
export const answerDialog = (d: Dialog): void => void (d.type() === 'confirm' ? d.accept() : d.dismiss()).catch(() => {});

export interface FormField {
  /** Stable id within the page load: data-proov-field="<form>-<n>". */
  key: string;
  tag: 'input' | 'textarea' | 'select';
  /** input type, "textarea", "select", or "radio" (a radio group is one field). */
  type: string;
  name: string;
  label: string;
  /** Marked required: the required attribute, aria-required, or a "*" in its label. */
  required: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  step?: number;
  pattern?: string;
  autocomplete?: string;
  /** Its placeholder, which often names the format it takes ("YYYY-MM-DD"). */
  placeholder?: string;
  /** File types a file input asks for (its accept attribute). */
  accept?: string;
  /** Option values (select, radio group). */
  options?: string[];
}

export type FormKind = 'search' | 'login' | 'account' | 'payment' | 'newsletter' | 'data';

export interface FoundForm {
  /** data-proov-form="<index>" on this page load. */
  index: number;
  /** The same form on another page (or after a reload) has the same signature. */
  signature: string;
  kind: FormKind;
  method: 'get' | 'post';
  action: string;
  /** True for a group of fields and a save button without a <form> element (common in apps). */
  formless: boolean;
  submitLabel: string;
  hasCaptcha: boolean;
  fields: FormField[];
}

interface RawForm {
  index: number;
  action: string;
  method: string;
  formless: boolean;
  submitLabel: string;
  hasCaptcha: boolean;
  hasPayment: boolean;
  isSearch: boolean;
  text: string;
  fields: FormField[];
}

// Buttons that save a group of fields when there is no <form> element.
const SAVE_WORDS = '^\\s*(save|submit|send|create|add|update|confirm|continue|apply|حفظ|إرسال|ارسال|إنشاء|إضافة|اضافة|تحديث|تأكيد)\\b';

/** How a person sends a <form>: its submit button, a button named for saving, or Enter in its only text box (the
 *  HTML rule). One with none (a sort list, filters) acts as it is used: the filter check takes its controls. */
export const SENDS_FORM = {
  buttons: 'button[type="submit"], input[type="submit"], input[type="image"], button:not([type])',
  enter: ['text', 'search', 'email', 'tel', 'url', 'password', 'number', 'date', 'month', 'week', 'time', 'datetime-local'].map((t) => `input[type="${t}"]`).concat('input:not([type])').join(', '),
  saveWords: SAVE_WORDS,
};
export type SendsForm = typeof SENDS_FORM;

const findInPage = inPage((sends: SendsForm): RawForm[] => {
  const SAVE = new RegExp(sends.saveWords, 'i');
  const SKIP_TYPES = ['hidden', 'submit', 'button', 'reset', 'image'];
  const visible = (el: Element) => {
    const r = (el as HTMLElement).getBoundingClientRect();
    const s = getComputedStyle(el as HTMLElement);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const textOf = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const labelOf = (el: HTMLElement): string => {
    const id = el.getAttribute('id');
    const forLabel = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
    const byIds = (el.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .map((x) => textOf(x ? document.getElementById(x) : null))
      .join(' ')
      .trim();
    return (
      textOf(forLabel) ||
      textOf(el.closest('label')) ||
      el.getAttribute('aria-label') ||
      byIds ||
      el.getAttribute('placeholder') ||
      el.getAttribute('name') ||
      ''
    ).slice(0, 80);
  };
  const out: RawForm[] = [];
  const containers: { el: HTMLElement; formless: boolean; submit: HTMLElement | null }[] = [];
  const named = (b: HTMLElement) => textOf(b) || (b as HTMLInputElement).value || b.getAttribute('aria-label') || '';
  for (const f of Array.from(document.querySelectorAll('form'))) {
    const submit = f.querySelector<HTMLElement>(sends.buttons) ?? Array.from(f.querySelectorAll<HTMLElement>('[role="button"], input[type="button"], button[type="button"]')).find((b) => visible(b) && SAVE.test(named(b))) ?? null;
    if (!submit && f.querySelectorAll(sends.enter).length !== 1) continue;
    containers.push({ el: f, formless: false, submit });
  }
  // Fields and a save button with no <form> around them: the smallest box around each save
  // button that has a field in it. Smallest first, so a dialog's "Save" wins over a page-wide
  // "Add …" button whose box would swallow the dialog.
  const loose: { el: HTMLElement; submit: HTMLElement; size: number }[] = [];
  for (const b of Array.from(document.querySelectorAll<HTMLElement>('button, [role="button"], input[type="button"]'))) {
    if (b.closest('form') || !visible(b)) continue;
    const label = named(b);
    if (!SAVE.test(label)) continue;
    let box: HTMLElement | null = b.parentElement;
    for (let up = 0; box && up < 6; up++, box = box.parentElement) {
      if (Array.from(box.querySelectorAll('input:not([type="hidden"]), textarea, select')).some(visible)) break;
    }
    if (box) loose.push({ el: box, submit: b, size: box.querySelectorAll('*').length });
  }
  for (const l of loose.sort((a, b) => a.size - b.size)) {
    if (!containers.some((c) => c.el === l.el || c.el.contains(l.el) || l.el.contains(c.el))) containers.push({ el: l.el, formless: true, submit: l.submit });
  }

  let index = 0;
  for (const c of containers) {
    const controls = Array.from(c.el.querySelectorAll<HTMLInputElement>('input, textarea, select')).filter(
      (el) => !SKIP_TYPES.includes((el.type || '').toLowerCase()) && visible(el) && !el.disabled && !el.readOnly && (!c.formless || !el.closest('form')),
    );
    if (!controls.length) continue;
    c.el.setAttribute('data-proov-form', String(index));
    c.submit?.setAttribute('data-proov-submit', String(index));
    const fields: FormField[] = [];
    const radios = new Map<string, FormField>();
    controls.forEach((el, i) => {
      const type = (el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : el.type || 'text').toLowerCase();
      const key = `${index}-${i}`;
      el.setAttribute('data-proov-field', key);
      const label = labelOf(el);
      const required = el.required || el.getAttribute('aria-required') === 'true' || /\*\s*$/.test(label);
      if (type === 'radio') {
        const group = radios.get(el.name);
        if (group) {
          group.options!.push(el.value);
          group.required ||= required;
          return;
        }
      }
      const num = (v: string | null) => (v !== null && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : undefined);
      const f: FormField = {
        key,
        tag: el.tagName.toLowerCase() as FormField['tag'],
        type,
        name: el.name || el.id || '',
        label: type === 'radio' ? textOf(el.closest('fieldset')?.querySelector('legend') ?? null) || el.name : label,
        required,
      };
      if (el.minLength > 0) f.minLength = el.minLength;
      if (el.maxLength > 0 && el.maxLength < 1_000_000) f.maxLength = el.maxLength;
      if (num(el.getAttribute('min')) !== undefined) f.min = num(el.getAttribute('min'))!;
      if (num(el.getAttribute('max')) !== undefined) f.max = num(el.getAttribute('max'))!;
      if (num(el.getAttribute('step')) !== undefined) f.step = num(el.getAttribute('step'))!;
      if (el.getAttribute('pattern')) f.pattern = el.getAttribute('pattern')!;
      if (el.getAttribute('autocomplete')) f.autocomplete = el.getAttribute('autocomplete')!;
      if (el.getAttribute('placeholder')) f.placeholder = el.getAttribute('placeholder')!.slice(0, 80);
      if (type === 'file' && el.getAttribute('accept')) f.accept = el.getAttribute('accept')!;
      if (type === 'select') f.options = Array.from((el as unknown as HTMLSelectElement).options).map((o) => o.value).filter(Boolean).slice(0, 20);
      if (type === 'radio') {
        f.options = [el.value];
        radios.set(el.name, f);
      }
      fields.push(f);
    });
    const form = c.el.tagName === 'FORM' ? (c.el as HTMLFormElement) : null;
    const submitLabel = c.submit ? textOf(c.submit) || (c.submit as HTMLInputElement).value || c.submit.getAttribute('aria-label') || '' : '';
    out.push({
      index,
      action: form?.action ?? '',
      method: (form?.method || (c.formless ? 'post' : 'get')).toLowerCase(),
      formless: c.formless,
      submitLabel: submitLabel.slice(0, 60),
      hasCaptcha: !!c.el.querySelector('.g-recaptcha, .h-captcha, .cf-turnstile, iframe[src*="captcha"], iframe[src*="turnstile"]'),
      hasPayment: !!c.el.querySelector('[autocomplete^="cc-"], input[name*="card" i], iframe[src*="stripe"], iframe[src*="payment"], iframe[src*="checkout"]'),
      isSearch: c.el.getAttribute('role') === 'search' || !!c.el.querySelector('input[type="search"]') || !!c.el.closest('[role="search"]'),
      text: textOf(c.el).slice(0, 300),
      fields,
    });
    index++;
  }
  return out;
});

const NEWSLETTER = /newsletter|subscribe|mailing list|اشترك|النشرة/i;

function kindOf(f: RawForm): FormKind {
  const passwords = f.fields.filter((x) => x.type === 'password');
  // "New password", "Change password", "Confirm": a password being set, not one to sign in with.
  const setsPassword = passwords.some((x) => x.autocomplete === 'new-password' || /\bnew\b|change|confirm|repeat|جديدة?|تأكيد|تغيير/i.test(`${x.name} ${x.label}`));
  if (f.hasPayment) return 'payment';
  if (passwords.length === 1 && !setsPassword && f.fields.length <= 3) return 'login';
  if (passwords.length) return 'account'; // sign-up, change password
  const text = f.fields.filter((x) => !['checkbox', 'radio', 'select'].includes(x.type));
  if (f.isSearch || (text.length === 1 && f.method === 'get' && /^(q|s|search|query|keyword|term)$/i.test(text[0]!.name))) return 'search';
  if (text.length === 1 && text[0]!.type === 'email' && NEWSLETTER.test(f.text)) return 'newsletter';
  return 'data';
}

/** The same form on another load: its kind of sending, address, button and fields. A run of numbered fields ("Tag 1",
 *  "Tag 2" or "tags[3]", by name or else by label) counts once, so the form stays the same form while "Add tag" grows it. */
export function signatureOf(f: { formless: boolean; method: string; submitLabel: string; fields: Pick<FormField, 'type' | 'name' | 'label'>[] }, action: string): string {
  const numbered = (x: Pick<FormField, 'name' | 'label'>) => /^(.*?\D)[\s._-]*\[?\d+\]?$/.exec(x.name || x.label)?.[1]?.trim().toLowerCase();
  const runs = new Set<string>();
  const fields: string[] = [];
  for (const x of f.fields) {
    const stem = numbered(x);
    if (stem) runs.add(`${x.type}:${stem}#`);
    else fields.push(`${x.type}:${x.name}`);
  }
  return [f.formless ? 'formless' : f.method, action, f.submitLabel.toLowerCase(), ...[...fields, ...runs].sort()].join('|');
}

/** Every form on the page, with its fields. Marks them with data-proov-form / data-proov-field. */
export async function findForms(page: Page): Promise<FoundForm[]> {
  const raw = await page.evaluate(findInPage, SENDS_FORM);
  return raw.map((f) => {
    let action = '';
    try {
      action = f.action ? new URL(f.action).pathname : '';
    } catch {
      action = f.action;
    }
    return {
      index: f.index,
      signature: signatureOf(f, action),
      kind: kindOf(f),
      method: f.method === 'get' ? 'get' : 'post',
      action: f.action,
      formless: f.formless,
      submitLabel: f.submitLabel,
      hasCaptcha: f.hasCaptcha,
      fields: f.fields,
    };
  });
}

/** A file to upload into a file field. */
export interface SampleFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** What to enter: a value per field key (text), true/false for a checkbox, null = leave empty. */
export type FormValues = Record<string, string | boolean | null>;

export interface CaseOutcome {
  /** The page let the form's data go out (a request or a page load with it). */
  attempted: boolean;
  /** Proov stopped that request before it left the browser. */
  stopped: boolean;
  /** HTTP status of the form's request, when it was sent. */
  status?: number;
  /** Fields the page marked as wrong (browser validation, aria-invalid, or an error next to it). */
  invalid: string[];
  /** Messages that appeared after pressing submit (errors, "saved", toasts). */
  messages: string[];
  /** Script errors thrown while the form was sent. */
  scriptErrors: string[];
  navigated: boolean;
  /** The page's text or fields changed after the press, on the same page (a row or a field added, a list grown): the
   *  press did something, though it sent nothing. */
  changed?: boolean;
  /** Fields Proov could not fill (gone, or not editable). */
  notFilled: string[];
  /** The submit button could not be pressed: what was on top of it, or why. */
  pressFailed?: string;
  /** The page after submitting (JPEG). */
  shot?: Uint8Array;
  /** With `evidence`: the screen that shows what was entered — the page after submitting when
   *  the form still holds the entry (the entry and the site's answer together), else the form
   *  filled in, just before submit (JPEG). */
  evidence?: Uint8Array;
  /** What a sent, accepted entry created, as far as the answer says: the request, and the new
   *  record's address (Location header) or id (JSON answer). For the cleanup ledger. */
  record?: { method: string; url: string; status: number; location?: string; id?: string };
  /** Every answer to the form's requests that left the browser, in order (two for a double
   *  submit the page did not stop). */
  statuses: number[];
  /** From pressing submit to the first answer. */
  answerMs?: number;
}

/** Whether a text field still holds what was typed into it after submit (a site may clear the
 *  form, or replace it with a message). */
async function entryStillShown(page: Page, form: FoundForm, values: FormValues): Promise<boolean> {
  const typed = form.fields
    .filter((f) => ['text', 'email', 'tel', 'url', 'search', 'textarea', 'password'].includes(f.type) && typeof values[f.key] === 'string' && values[f.key])
    .slice(0, 3)
    .map((f) => ({ key: f.key, value: values[f.key] as string }));
  if (!typed.length) return false;
  // One look at the page, no waiting on fields a single-page app may have removed.
  return page.evaluate(stillHolds, typed).catch(() => false);
}

const stillHolds = inPage((typed: { key: string; value: string }[]) =>
  typed.some(({ key, value }) => {
    const el = document.querySelector(`[data-proov-field="${key}"]`) as HTMLInputElement | HTMLTextAreaElement | null;
    return !!el && el.value === value;
  }),
);

/** A screenshot never holds a case up for long: a page that will not paint gets none. */
const SHOT_MS = 3000;

/** Lets several sessions send a form at the same moment: each calls `arrived` when its form's
 *  request is ready to leave, and the request waits for `release`. */
export interface HoldUntil {
  arrived: () => void;
  release: Promise<void>;
}

const markInvalid = inPage((keys: string[]): { invalid: string[]; messages: string[] } => {
  const ERR = '[role="alert"], .error, .errors, .invalid-feedback, .help-block.error, .field-error, .form-error, [class*="error" i], [class*="invalid" i]';
  const visible = (el: Element) => {
    const r = (el as HTMLElement).getBoundingClientRect();
    const s = getComputedStyle(el as HTMLElement);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const invalid: string[] = [];
  for (const key of keys) {
    const el = document.querySelector<HTMLInputElement>(`[data-proov-field="${key}"]`);
    if (!el) continue;
    // The browser's own message counts only when it was shown: its "invalid" event fired on
    // submit (a form with novalidate, or a script-only form, never shows one).
    const shown = ((window as unknown as { __proovInvalid?: string[] }).__proovInvalid ?? []).includes(key);
    let bad = shown || el.getAttribute('aria-invalid') === 'true';
    if (!bad) {
      const described = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id) => (id ? document.getElementById(id) : null));
      bad = described.some((d) => !!d && visible(d) && /\S/.test(d.textContent ?? '') && d.matches(ERR));
    }
    if (!bad) {
      // An error message drawn right next to the field (in its own wrapper).
      let box: Element | null = el.parentElement;
      for (let up = 0; box && up < 2 && !bad; up++, box = box.parentElement) {
        bad = Array.from(box.querySelectorAll(ERR)).some((e) => e !== el && !e.contains(el) && visible(e) && /\S/.test(e.textContent ?? ''));
      }
    }
    if (bad) invalid.push(key);
  }
  const MSG = '[role="alert"], [role="status"], [aria-live], .alert, .toast, .Toastify, .notification, .notice, .snackbar, .flash, .success, .message, .invalid-feedback, .error';
  const messages = Array.from(document.querySelectorAll(MSG))
    .filter(visible)
    .map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim())
    .filter((t) => t.length > 1 && t.length < 300);
  return { invalid, messages: [...new Set(messages)] };
});

const PHONE_TAIL = 9;
const PHONE_MIN = 7;

/** What identifies a phone number however it is written: its last digits, as a country code or a first zero
 *  comes and goes. Null for a number too short to tell from other text. */
export function phoneTail(phone: string): string | null {
  const tail = phone.replace(/\D/g, '').replace(/^0+/, '').slice(-PHONE_TAIL);
  return tail.length >= PHONE_MIN ? tail : null;
}

const markHidden = inPage((tails: string[]): number => {
  // By its digits, as a site may format what was typed, add a country code or write Arabic digits.
  const digits = (s: string) =>
    s
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
      .replace(/\D/g, '');
  let marked = 0;
  for (const el of Array.from(document.querySelectorAll('input, textarea'))) {
    const shown = digits((el as HTMLInputElement).value);
    if (tails.some((tail) => shown.endsWith(tail))) {
      el.setAttribute('data-proov-hide', '');
      marked++;
    }
  }
  return marked;
});

/** A screenshot with the fields showing these values covered. No screenshot rather than one that shows them. */
async function shotHiding(page: Page, hide?: string[]): Promise<Uint8Array> {
  const tails = (hide ?? []).flatMap((value) => phoneTail(value) ?? []);
  const covered = tails.length && (await page.evaluate(markHidden, tails));
  return page.screenshot({ type: 'jpeg', quality: 65, timeout: SHOT_MS, ...(covered ? { mask: [page.locator('[data-proov-hide]')] } : {}) });
}

const listenInvalid = inPage(() => {
  const w = window as unknown as { __proovInvalid: string[] };
  w.__proovInvalid = [];
  document.addEventListener('invalid', (e) => w.__proovInvalid.push((e.target as Element).getAttribute('data-proov-field') ?? ''), true);
});

// Hosts that only collect analytics, ads or error reports: a write to them is never a form's own.
const TELEMETRY =
  /(^|\.)(google-analytics\.com|analytics\.google\.com|googletagmanager\.com|doubleclick\.net|googleadservices\.com|facebook\.(com|net)|sentry\.io|segment\.(io|com)|mixpanel\.com|amplitude\.com|hotjar\.(com|io)|clarity\.ms|posthog\.com|bing\.com|tiktok\.com|linkedin\.com|snapchat\.com|ads-twitter\.com|pinterest\.com|cloudflareinsights\.com|nr-data\.net|datadoghq\.(com|eu)|fullstory\.com|heapanalytics\.com|bugsnag\.com|lr-ingest\.io|yandex\.ru)$/i;

const isWrite = (r: Request) => !['GET', 'HEAD', 'OPTIONS'].includes(r.method());

const isTelemetry = (r: Request) => {
  if (r.resourceType() === 'ping') return true; // navigator.sendBeacon
  try {
    return TELEMETRY.test(new URL(r.url()).hostname);
  } catch {
    return false;
  }
};

/** The new record's address or id from an accepted answer: a Location header, or an id in a
 *  JSON answer ({ id }, { data: { id } }, { _id }, { uuid }). */
async function recordOf(req: Request, res: Response): Promise<NonNullable<CaseOutcome['record']>> {
  const record: NonNullable<CaseOutcome['record']> = { method: req.method(), url: req.url(), status: res.status() };
  const headers = await res.allHeaders().catch((): Record<string, string> => ({}));
  if (headers['location']) record.location = headers['location'];
  if (/json/i.test(headers['content-type'] ?? '')) {
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const pick = (o: unknown) => {
      if (!o || typeof o !== 'object') return undefined;
      const v = (o as Record<string, unknown>)['id'] ?? (o as Record<string, unknown>)['_id'] ?? (o as Record<string, unknown>)['uuid'];
      return typeof v === 'string' || typeof v === 'number' ? String(v) : undefined;
    };
    const id = pick(body) ?? pick(body?.['data']);
    if (id) record.id = id;
  }
  return record;
}

/** Fill a form with `values`, press its submit button, and record what happened. Without `send`,
 *  nothing Proov types and no write leaves the browser: every write from the page (to any host,
 *  analytics included) and every request that carries the entry are stopped, from the first key
 *  typed to the end of the case. A search box keeps its GET requests: a search only reads. */
export async function runFormCase(
  page: Page,
  form: FoundForm,
  values: FormValues,
  opts: {
    send: boolean;
    shot?: boolean;
    /** Keep a screenshot that shows the entry, for a finding about this case. */
    evidence?: boolean;
    /** Values covered in its screenshots while a field shows them. */
    hide?: string[];
    file?: SampleFile;
    files?: Record<string, SampleFile>;
    /** Hold the form's first request until the others are ready too (several users at once). */
    hold?: HoldUntil;
    /** Press submit twice in quick succession (a double click). */
    twice?: boolean;
  },
): Promise<CaseOutcome> {
  const out: CaseOutcome = { attempted: false, stopped: false, invalid: [], messages: [], scriptErrors: [], navigated: false, notFilled: [], statuses: [] };
  const box = page.locator(`[data-proov-form="${form.index}"]`).first();
  // What was typed into free-text fields, long enough to recognise in an address (a GET
  // subscribe call, a JSONP script, a lookup while typing).
  const typed = form.fields
    .filter((f) => !['checkbox', 'radio', 'select', 'file', 'number', 'range', 'date', 'datetime-local', 'time', 'month', 'week', 'color'].includes(f.type))
    .map((f) => values[f.key])
    .filter((v): v is string => typeof v === 'string' && v.trim().length >= 4);
  // A field's own name with what was typed into it, in the address (?quantity=1), however short.
  const pairs = form.fields.filter((f) => f.name && typeof values[f.key] === 'string' && values[f.key]).map((f) => [f.name, values[f.key] as string] as const);
  const carriesEntry = (r: Request) => {
    const raw = r.url();
    const query = URL.canParse(raw) ? new URL(raw).searchParams : null;
    if (query && pairs.some(([name, value]) => query.get(name) === value)) return true;
    if (!typed.length) return false;
    let url = raw;
    try {
      url = decodeURIComponent(raw.replace(/\+/g, '%20'));
    } catch {
      // A malformed escape: match against the raw address.
    }
    return typed.some((v) => url.includes(v) || raw.includes(encodeURIComponent(v)));
  };
  let submitted = false;
  let formRequest: Request | null = null;
  const sentRequests = new Set<Request>();
  let blockedOther = false;
  // The form's own request, once submit is pressed: a page load in this tab, a write
  // (POST/PUT/PATCH/DELETE) or a request carrying the entry — to any host but analytics (the
  // site, or the form service it posts to: Formspree, HubSpot, Mailchimp …).
  const isFormRequest = (r: Request) => (r.isNavigationRequest() ? r.frame() === page.mainFrame() : (isWrite(r) || carriesEntry(r)) && !isTelemetry(r));
  const sameRequest = (a: Request, b: Request) => a.method() === b.method() && a.url().split('?')[0] === b.url().split('?')[0];
  const handler = async (route: Route) => {
    const r = route.request();
    const search = form.kind === 'search' && r.method() === 'GET';
    if (submitted && isFormRequest(r)) {
      out.attempted = true;
      const first = !formRequest;
      formRequest ??= r;
      if (opts.send || search) {
        // Counted as the form's answer only when it is the form's own request again (a double
        // click); the "thank you" page or a refetch that follows is not a second save.
        if (first || sameRequest(r, formRequest)) sentRequests.add(r);
        if (first && opts.hold) {
          opts.hold.arrived();
          await opts.hold.release;
        }
        return route.fallback();
      }
      out.stopped = true;
      return route.abort('blockedbyclient');
    }
    if (!opts.send && !search && (isWrite(r) || carriesEntry(r))) {
      blockedOther = true;
      return route.abort('blockedbyclient');
    }
    return route.fallback();
  };
  // What the page throws on opening (a broken theme script on every page) is not the form's doing; nor is another party's script.
  const errors = await watchErrors(page);
  const formPage = page.url();
  const onOpening = new Set(errors.all.map((e) => e.message));
  const firstOfCase = errors.all.length;
  // What a dialog said ("Message sent!", "Press OK to proceed!") is the page speaking too.
  const said: string[] = [];
  const onDialog = (d: Dialog) => {
    said.push(d.message().replace(/\s+/g, ' ').trim().slice(0, 200));
    answerDialog(d);
  };
  // Each request the form sent, once it is answered (or fails): a double click waits for both.
  const settled = new Set<Request>();
  const onResponse = (res: Response) => {
    if (!sentRequests.has(res.request())) return;
    out.statuses.push(res.status());
    settled.add(res.request());
  };
  const onFailed = (r: Request) => {
    if (sentRequests.has(r)) settled.add(r);
  };
  // Installed before the first key: a page that saves while you type is stopped too.
  const unroute = await addRoute(page, handler);
  page.on('dialog', onDialog);
  page.on('response', onResponse);
  page.on('requestfailed', onFailed);
  try {
    for (const f of form.fields) {
      const v = values[f.key];
      const el = page.locator(`[data-proov-field="${f.key}"]`).first();
      try {
        if (f.type === 'checkbox') {
          if (v === true) await el.check({ timeout: 2000 });
          else await el.uncheck({ timeout: 2000 });
        } else if (f.type === 'radio') {
          if (typeof v === 'string' && v) await page.locator(`input[type="radio"][name="${f.name}"][value="${v.replace(/"/g, '\\"')}"]`).first().check({ timeout: 2000 });
        } else if (f.type === 'select') {
          if (typeof v === 'string' && v) await el.selectOption(v, { timeout: 2000 });
        } else if (f.type === 'file') {
          // true = the sample file; a name = one of opts.files (a wrong type …).
          const file = typeof v === 'string' ? opts.files?.[v] : v ? opts.file : undefined;
          if (file) await el.setInputFiles(file, { timeout: 2000 });
        } else {
          await el.fill(typeof v === 'string' ? v : '', { timeout: 2000 });
        }
      } catch {
        out.notFilled.push(f.key);
      }
    }

    // The form as filled in, before the site can clear or replace it.
    let filled: Uint8Array | null = null;
    if (opts.evidence) {
      await box.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
      filled = await shotHiding(page, opts.hide).catch(() => null);
    }

    const before = new Set((await page.evaluate(markInvalid, [])).messages);
    await page.evaluate(listenInvalid);
    const shapeBefore = await pageShape(page);
    const startUrl = page.url();
    const marked = page.locator(`[data-proov-submit="${form.index}"]`).first();
    const submit = (await marked.count()) > 0 ? marked : box.locator('button[type="submit"], input[type="submit"], button:not([type])').first();
    const answerWithin = (ms: number) => page.waitForResponse((res) => res.request() === formRequest, { timeout: ms }).catch(() => null);
    let responded = answerWithin(8000);
    // A new document in the tab — also when it keeps the same address (a form posting to itself).
    let newDocument = false;
    let landed!: () => void;
    const arrived = new Promise<void>((r) => (landed = r));
    const onFrame = (f: Frame) => {
      if (f !== page.mainFrame()) return;
      newDocument = true;
      landed();
    };
    page.on('framenavigated', onFrame);
    submitted = true;
    const pressed = Date.now();
    if ((await submit.count()) > 0) {
      // Twice: the second press comes right after the first, as a double click does.
      const failed = (e: unknown) => {
        out.pressFailed = interceptedBy(e) ?? ((e as Error)?.message ?? '').split('\n')[0]?.slice(0, 160) ?? 'the button could not be pressed';
      };
      if (opts.twice) await submit.dblclick({ timeout: 3000 }).catch(failed);
      else await submit.click({ timeout: 3000 }).catch(failed);
    } else {
      const last = form.fields.filter((f) => !['checkbox', 'radio', 'select', 'file'].includes(f.type)).at(-1);
      if (last) await page.locator(`[data-proov-field="${last.key}"]`).press('Enter').catch(() => {});
    }
    // A request held for the others (several users at once) leaves only when they all arrived:
    // the site's 8 s to answer start then, not at the click.
    if (opts.hold) {
      await opts.hold.release;
      responded = answerWithin(8000);
    }
    await Promise.race([responded, page.waitForTimeout(2500)]);
    const sentRequest = formRequest as Request | null;
    if (sentRequest && !out.stopped) {
      const res = await responded;
      if (res) {
        out.answerMs = Date.now() - pressed;
        out.status = res.status();
        if (res.status() < 400) out.record = await recordOf(sentRequest, res);
      }
      // The answer can arrive before the next page takes over: wait for it, or the old page
      // would be read while it is being replaced.
      if (sentRequest.isNavigationRequest()) await Promise.race([arrived, page.waitForTimeout(8000)]);
    }
    // Pressed twice: the second save's answer counts as much as the first, so it gets the same
    // 8 s to arrive (it can come after the first and the page settling).
    if (opts.twice) {
      const until = Date.now() + 8000;
      while (Date.now() < until && [...sentRequests].some((r) => !settled.has(r))) await page.waitForTimeout(100);
    }
    page.off('framenavigated', onFrame);
    await page.waitForLoadState('load', { timeout: 8000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    // A script may still move the page (a redirect after saving): read it once it has arrived.
    const read = async () => {
      const navigated = newDocument || page.url() !== startUrl;
      const seen = await page.evaluate(markInvalid, navigated ? [] : form.fields.map((f) => f.key));
      return { navigated, ...seen };
    };
    let seen: Awaited<ReturnType<typeof read>>;
    try {
      seen = await read();
    } catch (e) {
      if (!/Execution context was destroyed|navigat/i.test((e as Error).message)) throw e;
      await page.waitForLoadState('load', { timeout: 8000 }).catch(() => {});
      seen = await read();
    }
    out.navigated = seen.navigated;
    if (!seen.navigated) out.changed = (await pageShape(page)) !== shapeBefore;
    out.invalid = seen.navigated ? [] : seen.invalid;
    out.messages = [...said, ...seen.messages.filter((m) => !before.has(m))];
    // The page after submit shows the entry and the site's answer together — unless Proov
    // stopped the request itself: then any "network error" on the page is Proov's doing, and
    // the form as filled in is the honest picture.
    const proovStopped = out.stopped || blockedOther;
    const stillFilled = opts.evidence && !seen.navigated && !proovStopped && (await entryStillShown(page, form, values));
    if (opts.shot || stillFilled) {
      const shot = await shotHiding(page, opts.hide).catch(() => null);
      if (shot && opts.shot) out.shot = shot;
      if (shot && stillFilled) out.evidence = shot;
    }
    if (opts.evidence && !out.evidence && filled) out.evidence = filled;
  } finally {
    page.off('dialog', onDialog);
    page.off('response', onResponse);
    page.off('requestfailed', onFailed);
    await unroute().catch(() => {});
  }
  out.scriptErrors = errors.all
    .slice(firstOfCase)
    .filter((e) => !onOpening.has(e.message) && sourceOf(e, formPage, errors).by === 'site')
    .map((e) => e.message.slice(0, 300));
  // When Proov stopped the request, the page's own code sees a failed network call ("Failed to
  // fetch") — that error is caused by Proov, not by the site.
  if (out.stopped || blockedOther) out.scriptErrors = out.scriptErrors.filter((m) => !/failed to fetch|networkerror|load failed|network request failed|aborted|ERR_BLOCKED/i.test(m));
  return out;
}

/** Buttons that open a form ("Add customer", "New quote", "إضافة"), for forms that only appear
 *  in a dialog. Never a delete / cancel / log-out control. */
export const OPENS_FORM = /^\s*(\+\s*)?(add|new|create|إضافة|اضافة|جديد|إنشاء)\b/i;

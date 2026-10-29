// Login executor — logs a customer's test account into their site, AI-free.
// It finds the login form the way a person would: the visible password field, the username or
// email field next to it, and the form's own submit button. It handles the common variants:
//   - one page with both fields (WordPress, Shopify, Laravel, Rails, Django, most custom sites)
//   - two steps: email first, then "Next", then the password
//   - a "Log in" button that opens the form in a dialog
//   - two-step login with an authenticator app: after the password the site asks for a code;
//     with the account's setup key Proov types the current code (one box or one box per digit)
//   - codes and sign-in links sent by email, to the test account's Proov inbox address: after
//     the password, or instead of one ("email me a sign-in link")
// Success is judged from what changed, never from guesses: the password field is gone or we
// left the login page, AND the session changed (new cookie or stored token). The password is
// typed into the field by this code only; it is never logged, stored in results or shown — every
// message that leaves this module is scrubbed of it (and of the authenticator setup key).

import type { BrowserContext, Locator, Page } from 'playwright';
import type { MailSource, SignInMail } from './inbox.js';
import { msLeftInWindow, totpCode, type TotpConfig } from './totp.js';

export type SessionState = Awaited<ReturnType<BrowserContext['storageState']>>;

export interface LoginInput {
  loginUrl: string;
  username: string;
  password: string;
  /** Setup key of the account's authenticator app, for sites with two-step login. */
  totp?: TotpConfig;
  /** The account's Proov inbox, for sites that email a sign-in code or link. */
  mail?: MailSource;
}

export type LoginFailure = 'unreachable' | 'no-form' | 'rejected' | 'captcha' | 'two-factor' | 'no-email' | 'error';

export interface LoginOutcome {
  ok: boolean;
  /** Where the site took the account after logging in (or where it stopped). */
  landingUrl: string;
  /** The page that showed the password field (after redirects and steps). A logged-in page
   *  that lands here again means the session ended. */
  formUrl?: string;
  failure?: LoginFailure;
  /** Plain-language result, safe to show and store (never contains the password). */
  message: string;
  ms: number;
}

const NOT_TEXT = ':not([type="password"]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]):not([type="search"])';
const USER_HINTS = [
  '[type="email"]',
  '[autocomplete="username"]',
  '[autocomplete="email"]',
  '[name*="user" i]',
  '[name*="email" i]',
  '[name*="login" i]',
  '[id*="user" i]',
  '[id*="email" i]',
  '[id*="login" i]',
  '[type="tel"]',
  '[name*="phone" i]',
  '[name*="mobile" i]',
];
const PASSWORD = 'input[type="password"]:visible';
const USER = USER_HINTS.map((h) => `input${h}${NOT_TEXT}:visible`).join(', ');
const ANY_TEXT = `input${NOT_TEXT}:visible`;
const FORM_SUBMIT = 'button[type="submit"]:visible, input[type="submit"]:visible, button:not([type]):visible';
const SUBMIT_NAME = /^\s*(log ?in|sign ?in|continue|next|submit|enter|تسجيل الدخول|دخول|متابعة|التالي)\s*$/i;
const OPEN_FORM_NAME = /^\s*(log ?in|sign ?in|تسجيل الدخول|دخول)\s*$/i;
const CAPTCHA = 'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], .g-recaptcha, .h-captcha, .cf-turnstile';
const visible = (list: string[]) => list.map((x) => `${x}:visible`).join(', ');
// Fields that are one-time-code fields by name.
const ONE_TIME_CODE = visible(['input[autocomplete="one-time-code"]', 'input[name*="otp" i]', 'input[id*="otp" i]', 'input[name*="2fa" i]', 'input[name*="mfa" i]', 'input[name*="authcode" i]']);
// Generic names ("code") that are only a code prompt when the page says so — a discount or
// gift-card box on an account page must not be mistaken for two-step login.
const MAYBE_CODE = visible(['input[name="code"]', 'input[id="code"]', 'input[name*="verification" i]']);
const CODE_WORDS = /authenticat|verification code|security code|two.?(factor|step)|2fa|one.?time|6.?digit|رمز التحقق|المصادقة|رمز الأمان/i;
// A code split into one box per digit.
const DIGIT_BOXES = 'input[maxlength="1"][inputmode="numeric"]:visible, input[maxlength="1"][type="tel"]:visible, input[maxlength="1"][autocomplete="one-time-code"]:visible, input[maxlength="1"][type="number"]:visible';
// The page says a code or link was sent by email.
const EMAIL_SENT = /check your (e-?mail|inbox)|we('ve| have)? (just )?(sent|emailed)|sent (you )?(a|an|the) .{0,30}(code|link)|e-?mailed you|magic link|sign.?in link|login link|code to your e-?mail|تحقق من بريدك|أرسلنا/i;
const CODE_SUBMIT_NAME = /^\s*(verify|confirm|continue|submit|next|log ?in|sign ?in|تحقق|تأكيد|متابعة|دخول|التالي)\s*$/i;
const ERROR_TEXT =
  '[role="alert"]:visible, .error:visible, .errors:visible, .alert-danger:visible, .alert-error:visible, .invalid-feedback:visible, .notice-error:visible, #login_error:visible, .form-error:visible, .field-error:visible';

/** Same page = same origin and path (query, hash and a trailing slash ignored). */
export function samePage(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.origin === y.origin && x.pathname.replace(/\/+$/, '') === y.pathname.replace(/\/+$/, '');
  } catch {
    return false;
  }
}

/** True when the HTML has a password field (a login form is showing). */
export function hasPasswordField(html: string): boolean {
  return /<input\b[^>]*\btype\s*=\s*["']?password\b/i.test(html);
}

/** Replace every occurrence of the secrets in a text (error messages can echo typed values). */
export function scrub(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) if (s) out = out.split(s).join('••••');
  return out;
}

async function first(scope: Page | Locator, selector: string): Promise<Locator | null> {
  const l = scope.locator(selector).first();
  return (await l.count()) > 0 ? l : null;
}

async function formOf(field: Locator): Promise<Locator | null> {
  const f = field.locator('xpath=ancestor::form[1]');
  return (await f.count()) > 0 ? f : null;
}

interface Fields {
  password: Locator | null;
  user: Locator | null;
  scope: Page | Locator;
  inForm: boolean;
}

// An email field on its own may belong to a newsletter box, not a login: filling and sending it
// would subscribe the test address. Such forms are never used as a login form.
const NEWSLETTER = /newsletter|subscribe|mailing list|اشترك|النشرة/i;

/** First username/email field (with no password field on the page) that is not a newsletter box. */
async function loneUserField(page: Page): Promise<Locator | null> {
  const all = page.locator(USER);
  const n = Math.min(await all.count(), 6);
  for (let i = 0; i < n; i++) {
    const field = all.nth(i);
    const attrs = `${(await field.getAttribute('name')) ?? ''} ${(await field.getAttribute('id')) ?? ''}`;
    const form = await formOf(field);
    const formText = form ? await form.innerText({ timeout: 1000 }).catch(() => '') : '';
    if (!NEWSLETTER.test(attrs) && !NEWSLETTER.test(formText)) return field;
  }
  return null;
}

async function findFields(page: Page): Promise<Fields> {
  const password = await first(page, PASSWORD);
  const anchor = password ?? (await loneUserField(page));
  const form = anchor ? await formOf(anchor) : null;
  const scope = form ?? page;
  const user = password ? ((await first(scope, USER)) ?? (await first(scope, ANY_TEXT))) : anchor;
  return { password, user, scope, inForm: !!form };
}

/** Press the form's own submit button; without a form, a button named like "Log in"; else Enter. */
async function submit(page: Page, f: Fields, lastField: Locator): Promise<void> {
  const btn = f.inForm
    ? await first(f.scope, FORM_SUBMIT)
    : await (async () => {
        const b = page.getByRole('button', { name: SUBMIT_NAME }).first();
        return (await b.count()) > 0 && (await b.isVisible()) ? b : null;
      })();
  if (btn) await btn.click({ timeout: 5000 });
  else await lastField.press('Enter');
}

const sessionFingerprint = (s: SessionState) =>
  JSON.stringify([s.cookies.map((c) => `${c.domain}|${c.name}=${c.value}`).sort(), s.origins.map((o) => [o.origin, o.localStorage.map((e) => `${e.name}=${e.value}`).sort()])]);

/** The code field(s) the site is asking for: one field, or one box per digit; null when none. */
async function codeFields(page: Page): Promise<Locator[] | null> {
  const boxes = page.locator(DIGIT_BOXES);
  const n = await boxes.count();
  if (n >= 4 && n <= 8) return Array.from({ length: n }, (_, i) => boxes.nth(i));
  const named = await first(page, ONE_TIME_CODE);
  if (named) return [named];
  const generic = await first(page, MAYBE_CODE);
  if (!generic) return null;
  const text = await page.locator('body').innerText({ timeout: 2000 }).catch(() => '');
  return CODE_WORDS.test(text) ? [generic] : null;
}

/** Type a one-time code into the code field(s), send it, and say whether it logged in: the code
 *  field is gone and the session changed or the site moved on. */
async function submitCode(ctx: BrowserContext, page: Page, fields: Locator[], code: string, before: string): Promise<boolean> {
  const codePage = page.url();
  if (fields.length === 1) await fields[0]!.fill(code);
  else for (let i = 0; i < fields.length; i++) await fields[i]!.fill(code[i] ?? '');
  const last = fields[fields.length - 1]!;
  const form = await formOf(fields[0]!);
  const btn = form
    ? await first(form, FORM_SUBMIT)
    : await (async () => {
        const b = page.getByRole('button', { name: CODE_SUBMIT_NAME }).first();
        return (await b.count()) > 0 && (await b.isVisible()) ? b : null;
      })();
  const reloaded = page.waitForEvent('load', { timeout: 15_000 }).catch(() => {});
  // Some sites send the code by themselves after the last digit: the button may be gone already.
  if (btn) await btn.click({ timeout: 5000 }).catch(() => {});
  else await last.press('Enter').catch(() => {});
  await Promise.race([
    page.waitForURL((u) => !samePage(u.href, codePage), { timeout: 15_000 }).catch(() => {}),
    last.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {}),
    reloaded,
  ]);
  await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  return !(await codeFields(page)) && (sessionFingerprint(await ctx.storageState()) !== before || !samePage(page.url(), codePage));
}

/** Type the authenticator code. A code typed in its last seconds can expire before the site
 *  checks it, so Proov waits for a fresh one then, and tries once more with the next code if
 *  the first is refused. */
async function enterCode(ctx: BrowserContext, page: Page, totp: TotpConfig, before: string): Promise<Omit<LoginOutcome, 'ms' | 'formUrl'>> {
  for (let tryNo = 0; tryNo < 2; tryNo++) {
    if (tryNo > 0 || msLeftInWindow(totp) < 5000) await page.waitForTimeout(msLeftInWindow(totp) + 500);
    const fields = await codeFields(page);
    if (!fields) break;
    if (await submitCode(ctx, page, fields, totpCode(totp), before)) {
      return { ok: true, landingUrl: page.url(), message: `Logged in with an authenticator code; the site opened ${page.url()}.` };
    }
  }
  const said = await visibleText(page, ERROR_TEXT);
  return {
    ok: false,
    failure: 'rejected',
    landingUrl: page.url(),
    message: `The site did not accept the authenticator code${said ? ` — it said: "${said}"` : ''}. Check the setup key: it must be the one this test account's authenticator app uses.`,
  };
}

/** Finish a login with the code or sign-in link the site emailed to the account's Proov inbox. */
async function emailStep(ctx: BrowserContext, page: Page, mail: MailSource, sinceMs: number, before: string, waitMs: number): Promise<Omit<LoginOutcome, 'ms' | 'formUrl'>> {
  let got: SignInMail | null;
  try {
    got = await mail.next(sinceMs, waitMs);
  } catch (e) {
    return { ok: false, failure: 'error', landingUrl: page.url(), message: `The Proov inbox could not be read (${(e as Error).message}).` };
  }
  if (!got) {
    return {
      ok: false,
      failure: 'no-email',
      landingUrl: page.url(),
      message: `No sign-in email reached ${mail.address} within ${Math.round(waitMs / 1000)} s. Check that the test account's email is this address and that this site sends email.`,
    };
  }
  const fields = await codeFields(page);
  if (got.code && fields) {
    if (await submitCode(ctx, page, fields, got.code, before)) {
      return { ok: true, landingUrl: page.url(), message: `Logged in with the code from the sign-in email; the site opened ${page.url()}.` };
    }
    const said = await visibleText(page, ERROR_TEXT);
    return { ok: false, failure: 'rejected', landingUrl: page.url(), message: `The site did not accept the code from its own email${said ? ` — it said: "${said}"` : ''}.` };
  }
  if (got.link) {
    await page.goto(got.link, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    // The link carries a token: never report it back, even when the site stays on it.
    const landing = samePage(page.url(), got.link) ? new URL(page.url()).origin + new URL(page.url()).pathname : page.url();
    const loggedIn = sessionFingerprint(await ctx.storageState()) !== before && (await page.locator(PASSWORD).count()) === 0 && !(await codeFields(page));
    return loggedIn
      ? { ok: true, landingUrl: landing, message: `Logged in with the sign-in link from email; the site opened ${landing}.` }
      : { ok: false, failure: 'rejected', landingUrl: landing, message: 'The sign-in link from the email did not log in (it may have expired or been used already).' };
  }
  return { ok: false, failure: 'rejected', landingUrl: page.url(), message: 'The sign-in email had a code, but the page has no field to type it in.' };
}

/** Does the page say a code or link was sent by email? */
async function saysEmailed(page: Page): Promise<boolean> {
  return EMAIL_SENT.test(await page.locator('body').innerText({ timeout: 2000 }).catch(() => ''));
}

async function visibleText(page: Page, selector: string): Promise<string> {
  const loc = page.locator(selector);
  const n = Math.min(await loc.count(), 5);
  for (let i = 0; i < n; i++) {
    const t = (await loc.nth(i).innerText({ timeout: 1000 }).catch(() => '')).replace(/\s+/g, ' ').trim();
    if (t) return t.slice(0, 200);
  }
  return '';
}

async function attempt(ctx: BrowserContext, page: Page, input: LoginInput, emailWaitMs: number): Promise<Omit<LoginOutcome, 'ms'>> {
  const res = await page.goto(input.loginUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  const status = res?.status() ?? 0;
  if (status >= 400) return { ok: false, failure: 'unreachable', landingUrl: page.url(), message: `The login page answered HTTP ${status}. Check the login page address.` };
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

  let f = await findFields(page);
  if (!f.password && !f.user) {
    // The form may sit behind a "Log in" button (a dialog or a hidden panel).
    const opener = page.getByRole('button', { name: OPEN_FORM_NAME }).or(page.getByRole('link', { name: OPEN_FORM_NAME })).first();
    if ((await opener.count()) > 0 && (await opener.isVisible())) {
      await opener.click({ timeout: 5000 }).catch(() => {});
      await page.locator(PASSWORD).or(page.locator(USER)).first().waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
      f = await findFields(page);
    }
  }
  if (!f.password && !f.user) {
    return {
      ok: false,
      failure: 'no-form',
      landingUrl: page.url(),
      message: `No login form found at ${page.url()} (looked for a password field, also after pressing "Log in"). Use the address of the page that shows the login fields.`,
    };
  }

  if (!f.password && f.user) {
    // Two-step login: the username or email first, then the password on the next step.
    const userPage = page.url();
    const beforeUser = sessionFingerprint(await ctx.storageState());
    const sinceUser = Date.now() - 2000;
    await f.user.fill(input.username);
    await submit(page, f, f.user);
    // Next comes a password field — or, on sites without passwords, word that an email was sent.
    const passwordStep = page.locator(PASSWORD).first();
    await Promise.race([
      passwordStep.waitFor({ state: 'visible', timeout: 10_000 }),
      page.getByText(EMAIL_SENT).first().waitFor({ state: 'visible', timeout: 10_000 }),
      page.locator(`${ONE_TIME_CODE}, ${DIGIT_BOXES}`).first().waitFor({ state: 'visible', timeout: 10_000 }),
    ]).catch(() => {});
    const appeared = await passwordStep.isVisible();
    if (!appeared && input.mail && ((await codeFields(page)) || (await saysEmailed(page)))) {
      // No password at all: the site emails a sign-in code or link instead.
      return { ...(await emailStep(ctx, page, input.mail, sinceUser, beforeUser, emailWaitMs)), formUrl: userPage };
    }
    if (!appeared) {
      const said = await visibleText(page, ERROR_TEXT);
      return {
        ok: false,
        failure: 'rejected',
        landingUrl: page.url(),
        message: `After entering the username, no password field appeared${said ? ` — the site said: "${said}"` : ''}.`,
      };
    }
    f = await findFields(page);
  } else if (f.user) {
    await f.user.fill(input.username);
  }
  const password = f.password!;
  await password.fill(input.password);

  const loginPage = page.url();
  const before = sessionFingerprint(await ctx.storageState());
  const sinceMs = Date.now() - 2000; // sign-in emails sent from now on (with a little clock slack)
  // Listen for the reload before submitting: a fast server can finish it while the click returns.
  const reloaded = page.waitForEvent('load', { timeout: 15_000 }).catch(() => {});
  await submit(page, f, password);
  // Whichever comes first: we left the login page, the form went away, or the page reloaded
  // (a rejected login usually re-renders the same page with an error).
  await Promise.race([
    page.waitForURL((u) => !samePage(u.href, loginPage), { timeout: 15_000 }).catch(() => {}),
    page.locator(PASSWORD).first().waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {}),
    reloaded,
  ]);
  await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

  const changed = sessionFingerprint(await ctx.storageState()) !== before;
  const left = !samePage(page.url(), loginPage);
  const passwordShowing = (await page.locator(PASSWORD).count()) > 0;
  // Two-step login: the password was accepted and the site now asks for a one-time code, from
  // an authenticator app or sent by email.
  if (!passwordShowing && (await codeFields(page))) {
    if (input.mail && (!input.totp || (await saysEmailed(page)))) return { ...(await emailStep(ctx, page, input.mail, sinceMs, before, emailWaitMs)), formUrl: loginPage };
    if (input.totp) return { ...(await enterCode(ctx, page, input.totp, before)), formUrl: loginPage };
    return {
      ok: false,
      failure: 'two-factor',
      landingUrl: page.url(),
      message:
        "The site asked for a one-time code (two-step login). If the code comes from an authenticator app, add the account's setup key to this login; if it comes by email, turn on email sign-in for this login and give the test account its Proov inbox address. Codes sent by text message are not supported yet.",
      formUrl: loginPage,
    };
  }
  // Password accepted, and the site emailed a link to confirm this sign-in.
  if (!passwordShowing && input.mail && !(left && changed) && (await saysEmailed(page))) {
    return { ...(await emailStep(ctx, page, input.mail, sinceMs, before, emailWaitMs)), formUrl: loginPage };
  }
  // A logged-in page may have its own password field ("change password"), so leaving the login
  // page with a new session counts even when a password field is visible.
  if ((left && changed) || (!passwordShowing && (left || changed))) {
    return { ok: true, landingUrl: page.url(), formUrl: loginPage, message: `Logged in; the site opened ${page.url()}.` };
  }
  if ((await page.locator(CAPTCHA).count()) > 0) {
    return {
      ok: false,
      failure: 'captcha',
      landingUrl: page.url(),
      message: 'The login form has a CAPTCHA. Proov never solves CAPTCHAs — on a staging site, turn it off for the test account or use a test key.',
      formUrl: loginPage,
    };
  }
  const said = await visibleText(page, ERROR_TEXT);
  return {
    ok: false,
    failure: 'rejected',
    landingUrl: page.url(),
    message: `The site did not accept the login${said ? ` — it said: "${said}"` : ''}. Check the username and password.`,
    formUrl: loginPage,
  };
}

/** Log in inside `ctx`. On success the context holds the logged-in session (cookies and
 *  storage) — use it directly, or save it with ctx.storageState() for fresh contexts. */
export async function performLogin(ctx: BrowserContext, input: LoginInput, opts: { timeoutMs?: number; emailWaitMs?: number } = {}): Promise<LoginOutcome> {
  const t0 = Date.now();
  // How long a sign-in email may take to arrive.
  const emailWaitMs = opts.emailWaitMs ?? 60_000;
  // A two-step login may wait for a fresh authenticator code (up to one period) and retry once,
  // or wait for an email.
  const timeoutMs = opts.timeoutMs ?? 60_000 + (input.totp ? 2 * input.totp.period * 1000 : 0) + (input.mail ? emailWaitMs : 0);
  const secrets = [input.password, input.totp?.secret ?? ''];
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.dismiss().catch(() => {}));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const out = await Promise.race([
      attempt(ctx, page, input, emailWaitMs),
      new Promise<Omit<LoginOutcome, 'ms'>>((resolve) => {
        timer = setTimeout(() => resolve({ ok: false, failure: 'error', landingUrl: input.loginUrl, message: `The login did not finish within ${Math.round(timeoutMs / 1000)} s.` }), timeoutMs);
      }),
    ]);
    return { ...out, message: scrub(out.message, secrets), ms: Date.now() - t0 };
  } catch (e) {
    const first = ((e as Error).message ?? String(e)).split('\n')[0] ?? 'browser error';
    const unreachable = /net::|ERR_|ECONNREFUSED|ENOTFOUND/.test(first);
    return {
      ok: false,
      failure: unreachable ? 'unreachable' : 'error',
      landingUrl: input.loginUrl,
      message: scrub(unreachable ? `The login page could not be opened (${first}).` : `The login failed with a browser error: ${first}`, secrets),
      ms: Date.now() - t0,
    };
  } finally {
    clearTimeout(timer);
    await page.close().catch(() => {});
  }
}

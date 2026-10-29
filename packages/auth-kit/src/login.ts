// Login executor — logs a customer's test account into their site, AI-free.
// It finds the login form the way a person would: the visible password field, the username or
// email field next to it, and the form's own submit button. It handles the common variants:
//   - one page with both fields (WordPress, Shopify, Laravel, Rails, Django, most custom sites)
//   - two steps: email first, then "Next", then the password
//   - a "Log in" button that opens the form in a dialog
// Success is judged from what changed, never from guesses: the password field is gone or we
// left the login page, AND the session changed (new cookie or stored token). The password is
// typed into the field by this code only; it is never logged, stored in results or shown — every
// message that leaves this module is scrubbed of it.

import type { BrowserContext, Locator, Page } from 'playwright';

export type SessionState = Awaited<ReturnType<BrowserContext['storageState']>>;

export interface LoginInput {
  loginUrl: string;
  username: string;
  password: string;
}

export type LoginFailure = 'unreachable' | 'no-form' | 'rejected' | 'captcha' | 'two-factor' | 'error';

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
const ONE_TIME_CODE =
  'input[autocomplete="one-time-code"]:visible, input[name*="otp" i]:visible, input[id*="otp" i]:visible, input[name*="totp" i]:visible, input[name*="2fa" i]:visible, input[name*="verification" i]:visible';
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

async function visibleText(page: Page, selector: string): Promise<string> {
  const loc = page.locator(selector);
  const n = Math.min(await loc.count(), 5);
  for (let i = 0; i < n; i++) {
    const t = (await loc.nth(i).innerText({ timeout: 1000 }).catch(() => '')).replace(/\s+/g, ' ').trim();
    if (t) return t.slice(0, 200);
  }
  return '';
}

async function attempt(ctx: BrowserContext, page: Page, input: LoginInput): Promise<Omit<LoginOutcome, 'ms'>> {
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
    await f.user.fill(input.username);
    await submit(page, f, f.user);
    const appeared = await page
      .locator(PASSWORD)
      .first()
      .waitFor({ state: 'visible', timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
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
  await submit(page, f, password);
  // Whichever comes first: we left the login page, the form went away, or the page reloaded
  // (a rejected login usually re-renders the same page with an error).
  await Promise.race([
    page.waitForURL((u) => !samePage(u.href, loginPage), { timeout: 15_000 }).catch(() => {}),
    page.locator(PASSWORD).first().waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {}),
    page.waitForEvent('load', { timeout: 15_000 }).catch(() => {}),
  ]);
  await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});

  const changed = sessionFingerprint(await ctx.storageState()) !== before;
  const left = !samePage(page.url(), loginPage);
  const passwordShowing = (await page.locator(PASSWORD).count()) > 0;
  // A logged-in page may have its own password field ("change password"), so leaving the login
  // page with a new session counts even when a password field is visible.
  if ((left && changed) || (!passwordShowing && (left || changed))) {
    if ((await page.locator(ONE_TIME_CODE).count()) > 0) {
      return {
        ok: false,
        failure: 'two-factor',
        landingUrl: page.url(),
        message: 'The site asked for a one-time code (two-step login). Turn two-step login off for the test account, or use an account without it.',
        formUrl: loginPage,
      };
    }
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
export async function performLogin(ctx: BrowserContext, input: LoginInput, opts: { timeoutMs?: number } = {}): Promise<LoginOutcome> {
  const t0 = Date.now();
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.dismiss().catch(() => {}));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const out = await Promise.race([
      attempt(ctx, page, input),
      new Promise<Omit<LoginOutcome, 'ms'>>((resolve) => {
        timer = setTimeout(() => resolve({ ok: false, failure: 'error', landingUrl: input.loginUrl, message: `The login did not finish within ${Math.round(timeoutMs / 1000)} s.` }), timeoutMs);
      }),
    ]);
    return { ...out, message: scrub(out.message, [input.password]), ms: Date.now() - t0 };
  } catch (e) {
    const first = ((e as Error).message ?? String(e)).split('\n')[0] ?? 'browser error';
    const unreachable = /net::|ERR_|ECONNREFUSED|ENOTFOUND/.test(first);
    return {
      ok: false,
      failure: unreachable ? 'unreachable' : 'error',
      landingUrl: input.loginUrl,
      message: scrub(unreachable ? `The login page could not be opened (${first}).` : `The login failed with a browser error: ${first}`, [input.password]),
      ms: Date.now() - t0,
    };
  } finally {
    clearTimeout(timer);
    await page.close().catch(() => {});
  }
}

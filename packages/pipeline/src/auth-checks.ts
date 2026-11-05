// The fixed sign-in checks a change to login code gets from each saved test account, whatever its
// ticket says. Each runs in a browser context of its own, so the scan's own sessions are kept.

import { hasPasswordField, looksLikeSignIn, samePage } from '@proov/auth-kit';
import { inPage, type BrowserSession, type DetectorCandidate } from '@proov/browser';
import { loggedInUrlRisk } from '@proov/safety';
import type { ChangeCheckResult, ChangeContext, CheckOutcome } from './change.js';
import type { RoleSession } from './role-session.js';

type Context = Awaited<ReturnType<BrowserSession['newContext']>>;

const AUTH_PATH = /auth|log-?in|log-?out|sign-?in|sign-?out|session|jwt|oauth|sso|saml|passw|credential|permission|rbac|middleware|guard|token/i;
const AUTH_WORDS = /\b(auth\w*|log ?in|log ?out|sign(ed)? ?in|sign ?out|session\w*|jwt|oauth|sso|saml|password\w*|credential\w*|permission\w*|rbac|roles?|tokens?)\b/i;

/** Whether a change touches sign-in: by a file, by what its changed code is used by, or by what it says it does. */
export function authChanged(ctx: ChangeContext): boolean {
  return (ctx.files ?? []).some((f) => AUTH_PATH.test(f.path)) || (ctx.impact ?? []).some((i) => AUTH_PATH.test(i.symbol)) || AUTH_WORDS.test(`${ctx.title ?? ''} ${ctx.summary ?? ''} ${ctx.ticket?.title ?? ''}`);
}

const MAX_ROLES = 3;
const MAX_PAGES_PER_ROLE = 5;
const SAME_PAGE = 0.7;
const OTHER_PAGE = 0.3;
const LOG_OUT = /\b(log ?out|log ?off|sign ?out|sign ?off)\b|تسجيل الخروج|خروج/i;

interface Seen {
  status: number;
  finalUrl: string;
  lines: Set<string>;
  signIn: boolean;
}

const linesOf = (text: string) => new Set(text.split('\n').map((l) => l.trim()).filter(Boolean));

async function look(ctx: Context, url: string): Promise<Seen | null> {
  const page = await ctx.newPage();
  try {
    const answer = await page.goto(url, { waitUntil: 'load', timeout: 20_000 });
    await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
    const finalUrl = page.url();
    const text = await page.locator('body').innerText({ timeout: 5_000 });
    return { status: answer?.status() ?? 0, finalUrl, lines: linesOf(text), signIn: looksLikeSignIn(finalUrl) || hasPasswordField(await page.content()) };
  } catch (e) {
    console.warn(`[auth-checks] ${new URL(url).pathname} could not be opened: ${(e as Error).message.split('\n')[0]}`);
    return null;
  } finally {
    await page.close().catch(() => {});
  }
}

const opensForAccount = (s: Seen | null): s is Seen => !!s && s.status >= 200 && s.status < 400 && !s.signIn && s.lines.size > 0;

/** How much of the signed-in page shows in the other view: the same page, a door, or too close to call. */
function stance(signedIn: Seen, url: string, other: Seen): 'open' | 'closed' | 'unclear' {
  if (other.status >= 400 || other.signIn || !samePage(other.finalUrl, url)) return 'closed';
  const shared = [...signedIn.lines].filter((l) => other.lines.has(l)).length / signedIn.lines.size;
  return shared >= SAME_PAGE ? 'open' : shared < OTHER_PAGE ? 'closed' : 'unclear';
}

const clearStorage = inPage(() => {
  localStorage.clear();
  sessionStorage.clear();
});

const pathOf = (url: string) => new URL(url).pathname;

export interface AuthPage {
  url: string;
  status: number;
  role?: string;
}

export interface AuthChecks {
  results: ChangeCheckResult[];
  candidates: DetectorCandidate[];
}

interface AuthOptions {
  session: BrowserSession;
  roles: Map<string, RoleSession>;
  pages: AuthPage[];
  newContext: (role?: string) => Promise<Context | null>;
  /** A wrong password and a logout send a form: with the owner's permission, or on a test site. */
  allowWrites: boolean;
  /** One account opening another's pages: on a test site only (rulebook § 12). */
  testSite: boolean;
  origin: string;
  onCheck?: (name: string) => Promise<void>;
}

/** Collects what the checks found. Each check says what it proved, and only a proof can be a bug. */
class Report {
  readonly results: ChangeCheckResult[] = [];
  readonly candidates: DetectorCandidate[] = [];

  constructor(private readonly startUrl: string) {}

  check(name: string, verify: string, outcome: CheckOutcome, steps: string[], reason?: string, role?: string): void {
    this.results.push({ name: `Login: ${name}`, verify, startUrl: this.startUrl, outcome, steps: steps.map((s, i) => `${i + 1}. ${s}`), ...(reason ? { reason } : {}), ...(role ? { role } : {}) });
  }

  /** `second-look`: the AI's verification may still demote it. `review`: a person decides. */
  finding(ruleId: string, severity: 'S1' | 'S2' | 'S3', title: string, detail: string, locator: string, certainty: 'bug' | 'second-look' | 'review'): void {
    this.candidates.push({
      detector: 'auth-change',
      ruleId,
      category: 'security',
      severity,
      oracle: 'purpose',
      deterministic: certainty !== 'second-look',
      reproductions: 2,
      ...(certainty === 'review' ? { needsReview: true } : {}),
      title,
      locator,
      detail,
    });
  }
}

/** A saved login the site refused in this scan: the change may have broken it, or the password changed. */
function refusedLogins(o: AuthOptions, report: Report): void {
  for (const [role, r] of o.roles) {
    if (r.outcome?.failure !== 'rejected') continue;
    report.check(`the "${role}" account signs in`, 'The saved test account signs in', 'failed', [`Signing in as ${role} was refused`], r.outcome.message, role);
    report.finding('auth-login-refused', 'S2', `The saved "${role}" login was refused`, 'The site refused this test account, which signs in with a saved password. If its password did not change, the change broke signing in.', `login:${role}`, 'review');
  }
}

async function wrongPassword(o: AuthOptions, report: Report, accounts: [string, RoleSession][]): Promise<void> {
  const name = 'a wrong password is refused';
  const verify = 'A wrong password does not sign in';
  await o.onCheck?.('a wrong password');
  const account = accounts.find(([, r]) => r.signsInWithPassword);
  if (!account) return report.check(name, verify, 'not-verified', [], 'No saved test account signs in with only a password.');
  if (!o.allowWrites) return report.check(name, verify, 'not-verified', [], 'A failed sign-in sends the login form: Proov tries it on a test site, or with "Submit forms with test data".');
  const [role, session] = account;
  const out = await session.tryWrongPassword(o.session);
  const step = `Signing in as ${role} with a wrong password ${out?.ok ? 'worked' : 'was refused'}`;
  if (out?.ok) {
    report.check(name, verify, 'failed', [step], 'It signed in with a wrong password.');
    return report.finding('auth-wrong-password-accepted', 'S1', `A wrong password signs in to the "${role}" account`, 'Proov typed a wrong password into the login form once, and the site signed in.', `login:${role}:wrong-password`, 'bug');
  }
  if (out?.failure === 'rejected') return report.check(name, verify, 'passed', [step]);
  report.check(name, verify, 'not-verified', [], out?.message ?? 'The login could not be tried.');
}

/** Opens each of an account's own pages as a visitor. Returns what each looked like signed in. */
async function closedToVisitor(o: AuthOptions, report: Report, role: string, urls: string[], mine: Context, visitor: Context): Promise<Map<string, Seen>> {
  const name = `"${role}" pages are closed to a visitor`;
  const verify = 'A signed-in page does not open with no login';
  const signedIn = new Map<string, Seen>();
  const steps: string[] = [];
  let open = 0;
  let unclear = 0;
  for (const url of urls) {
    const own = await look(mine, url);
    if (!opensForAccount(own)) continue;
    signedIn.set(url, own);
    const seen = await look(visitor, url);
    if (!seen) continue;
    const first = stance(own, url, seen);
    if (first === 'open') {
      const again = await look(visitor, url);
      if (again && stance(own, url, again) === 'open') {
        open++;
        steps.push(`${pathOf(url)} with no login opened the same page, twice`);
        report.finding('auth-page-open', 'S2', `A signed-in page opens with no login: ${pathOf(url)}`, `As "${role}" and with no login at all, this address shows the same page.`, `auth:${pathOf(url)}:no-login`, 'second-look');
        continue;
      }
    }
    if (first === 'unclear') unclear++;
    steps.push(`${pathOf(url)} with no login ${first === 'closed' ? 'stayed closed' : 'showed part of the page'}`);
  }
  if (open) report.check(name, verify, 'failed', steps, `${open} of ${signedIn.size} signed-in page(s) opened with no login.`, role);
  else if (!signedIn.size) report.check(name, verify, 'not-verified', steps, `The pages "${role}" reached did not open for it in this check.`, role);
  else if (unclear) report.check(name, verify, 'not-verified', steps, 'Part of a signed-in page shows with no login: it may be a public version of the page.', role);
  else report.check(name, verify, 'passed', steps, undefined, role);
  return signedIn;
}

/** No cookies or stored tokens left in this browser: the page must close. */
async function endedSession(o: AuthOptions, report: Report, role: string, url: string, own: Seen): Promise<void> {
  const name = `an ended "${role}" session closes its pages`;
  const verify = 'A page closes once the session has ended';
  await o.onCheck?.(`an ended "${role}" session`);
  const ending = await o.newContext(role);
  if (!ending) return report.check(name, verify, 'not-verified', [], `The "${role}" test login did not work for this check.`, role);
  try {
    const page = await ending.newPage();
    await page.goto(url, { waitUntil: 'load', timeout: 20_000 });
    await page.evaluate(clearStorage);
    await page.close();
    await ending.clearCookies();
    const after = await look(ending, url);
    const was = after ? stance(own, url, after) : 'unclear';
    if (was === 'open') {
      report.check(name, verify, 'failed', [`${pathOf(url)} still opened with no cookies and no stored login`], 'The page still opens after the session has ended.', role);
      report.finding('auth-session-survives', 'S2', `A page still opens after the session has ended: ${pathOf(url)}`, `Proov removed the "${role}" account's cookies and stored data from the browser and opened the page again.`, `auth:${pathOf(url)}:ended`, 'second-look');
    } else if (was === 'closed') report.check(name, verify, 'passed', [`${pathOf(url)} closed with no cookies and no stored login`], undefined, role);
    else report.check(name, verify, 'not-verified', [], 'Part of the page still shows: it may be a public version of it.', role);
  } catch (e) {
    report.check(name, verify, 'not-verified', [], `The page could not be opened: ${(e as Error).message.split('\n')[0]}`, role);
  } finally {
    await ending.close().catch(() => {});
  }
}

/** Logging out, in a sign-in of its own so the scan's session stays: a password account can sign in again. */
async function logsOut(o: AuthOptions, report: Report, role: string, session: RoleSession, url: string, own: Seen): Promise<void> {
  const name = `"${role}" logs out`;
  const verify = 'Logging out closes the signed-in pages';
  if (!session.signsInWithPassword) return report.check(name, verify, 'not-verified', [], 'Proov logs out only an account it can sign in again with a password; a pasted session would end for good.', role);
  if (!o.allowWrites) return report.check(name, verify, 'not-verified', [], 'Logging out sends a request: Proov tries it on a test site, or with "Submit forms with test data".', role);
  await o.onCheck?.(`"${role}" logging out`);
  const landing = session.outcome?.landingUrl ?? url;
  const done = await session.withFreshLogin(o.session, async (ctx) => {
    const page = await ctx.newPage();
    await page.goto(landing, { waitUntil: 'load', timeout: 20_000 });
    const control = page.getByRole('link', { name: LOG_OUT }).or(page.getByRole('button', { name: LOG_OUT })).first();
    if (!(await control.count())) return null;
    await control.click({ timeout: 5_000 });
    await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
    const after = await look(ctx, url);
    await page.goBack({ timeout: 10_000 }).catch(() => null);
    const shown = await page.locator('body').innerText({ timeout: 5_000 }).catch(() => '');
    const back: Seen = { status: 200, finalUrl: page.url(), lines: linesOf(shown), signIn: looksLikeSignIn(page.url()) || hasPasswordField(await page.content()) };
    return { after, back };
  }, 'no-login' as const);
  if (done === 'no-login') return report.check(name, verify, 'not-verified', [], 'Proov could not sign in again for this check.', role);
  if (!done) return report.check(name, verify, 'not-verified', [], 'Proov found no "Log out" button or link on the first page; it may be inside a menu.', role);
  const was = done.after ? stance(own, url, done.after) : 'unclear';
  if (was === 'open') {
    report.check(name, verify, 'failed', ['Pressed Log out', `${pathOf(url)} still opened`], 'The signed-in page still opens after logging out.', role);
    return report.finding('auth-logout-keeps-session', 'S2', `Log out does not end the session: "${role}"`, `After pressing Log out, ${pathOf(url)} still opens for this browser.`, `auth:${role}:log-out`, 'bug');
  }
  if (was === 'unclear') return report.check(name, verify, 'not-verified', ['Pressed Log out'], 'Part of the page still shows after logging out.', role);
  report.check(name, verify, 'passed', ['Pressed Log out', `${pathOf(url)} closed`], undefined, role);
  if (samePage(done.back.finalUrl, url) && stance(own, url, { ...done.back, finalUrl: url }) === 'open') {
    report.finding('auth-back-after-logout', 'S3', `Back reopens a signed-in page after logging out: ${pathOf(url)}`, 'The browser shows the page again from its memory: anyone at this computer can read it. Sending Cache-Control: no-store on signed-in pages stops this.', `auth:${pathOf(url)}:back`, 'review');
  }
}

/** One account opening what only another reached: never on production (rulebook § 12). */
async function reachBetweenAccounts(o: AuthOptions, report: Report, role: string, other: string, theirs: string[]): Promise<void> {
  const reached = new Set(o.pages.filter((p) => p.role === other && p.status === 200).map((p) => p.url));
  const onlyTheirs = theirs.filter((u) => !reached.has(u));
  if (!onlyTheirs.length) return;
  const name = `"${other}" stays out of what only "${role}" reaches`;
  const verify = 'An account does not open a page only another account reaches';
  await o.onCheck?.(`"${other}" on pages of "${role}"`);
  const a = await o.newContext(role);
  const b = await o.newContext(other);
  try {
    if (!a || !b) return report.check(name, verify, 'not-verified', [], 'A test login did not work for this check.', other);
    const steps: string[] = [];
    let opened = 0;
    for (const url of onlyTheirs) {
      const own = await look(a, url);
      const seen = await look(b, url);
      if (!opensForAccount(own) || !seen) continue;
      const was = stance(own, url, seen);
      steps.push(`${pathOf(url)} as ${other} ${was === 'open' ? 'opened the same page' : was === 'closed' ? 'stayed closed' : 'showed part of the page'}`);
      if (was !== 'open') continue;
      opened++;
      report.finding('auth-role-reach', 'S2', `"${other}" can open a page only "${role}" reached: ${pathOf(url)}`, `No link led "${other}" to this page, but its address opens it. If this account is meant to see it, mark this as not a bug.`, `auth:${pathOf(url)}:${other}`, 'review');
    }
    if (opened) report.check(name, verify, 'not-verified', steps, `${opened} page(s) opened: a person decides whether "${other}" is meant to see them.`, other);
    else if (steps.length) report.check(name, verify, 'passed', steps, undefined, other);
    else report.check(name, verify, 'not-verified', [], 'These pages did not open in this check.', other);
  } finally {
    await a?.close().catch(() => {});
    await b?.close().catch(() => {});
  }
}

export async function runAuthChecks(o: AuthOptions): Promise<AuthChecks> {
  const report = new Report(`${o.origin}/`);
  const accounts = [...o.roles.entries()].filter(([, r]) => r.state).slice(0, MAX_ROLES);
  const visitorPages = new Set(o.pages.filter((p) => !p.role).map((p) => p.url));
  const pagesOf = (role: string) => o.pages.filter((p) => p.role === role && p.status === 200 && !visitorPages.has(p.url) && !loggedInUrlRisk(p.url)).slice(0, MAX_PAGES_PER_ROLE).map((p) => p.url);

  refusedLogins(o, report);
  await wrongPassword(o, report, accounts);

  for (const [role, session] of accounts) {
    const name = `"${role}" pages are closed to a visitor`;
    const verify = 'A signed-in page does not open with no login';
    const urls = pagesOf(role);
    if (!urls.length) {
      report.check(name, verify, 'not-verified', [], `Proov found no page only "${role}" reached.`, role);
      continue;
    }
    await o.onCheck?.(`"${role}" pages with no login`);
    const mine = await o.newContext(role);
    const visitor = await o.newContext();
    try {
      if (!mine || !visitor) {
        report.check(name, verify, 'not-verified', [], `The "${role}" test login did not work for this check.`, role);
        continue;
      }
      const signedIn = await closedToVisitor(o, report, role, urls, mine, visitor);
      const [first] = signedIn.entries();
      if (!first) continue;
      await endedSession(o, report, role, first[0], first[1]);
      await logsOut(o, report, role, session, first[0], first[1]);
    } finally {
      await visitor?.close().catch(() => {});
      await mine?.close().catch(() => {});
    }
  }

  if (o.testSite) {
    for (const [role] of accounts) {
      for (const [other] of accounts) {
        if (other !== role) await reachBetweenAccounts(o, report, role, other, pagesOf(role));
      }
    }
  }
  return { results: report.results, candidates: report.candidates };
}

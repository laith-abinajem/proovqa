// Session import — for sites whose only sign-in is Google, Microsoft or another identity
// provider. Proov never automates those providers' login pages (they block robots and forbid it);
// instead the owner signs in to the test account in their own browser and pastes the session.
// Accepted: a cookie export (Cookie-Editor / EditThisCookie JSON), a Cookie header copied from
// the browser's developer tools ("a=1; b=2"), or a Playwright storage state. Only the site's own
// cookies (and local storage) are kept: a pasted export of a whole browser keeps nothing else.

import type { BrowserContext } from 'playwright';
import { samePage, type LoginOutcome, type SessionState } from './login.js';

type Cookie = SessionState['cookies'][number];

const bare = (h: string) => h.toLowerCase().replace(/^\.?(www\.)?/, '');

function onSite(domain: string, siteHost: string): boolean {
  const d = bare(domain);
  return d === siteHost || d.endsWith(`.${siteHost}`) || siteHost.endsWith(`.${d}`);
}

const SAME_SITE: Record<string, Cookie['sameSite']> = { no_restriction: 'None', none: 'None', lax: 'Lax', strict: 'Strict' };

interface ExportedCookie {
  name?: unknown;
  value?: unknown;
  domain?: unknown;
  path?: unknown;
  expires?: unknown;
  expirationDate?: unknown;
  secure?: unknown;
  httpOnly?: unknown;
  sameSite?: unknown;
}

function fromExport(c: ExportedCookie, site: URL): Cookie | null {
  if (typeof c.name !== 'string' || !c.name || typeof c.value !== 'string') return null;
  const domain = typeof c.domain === 'string' && c.domain ? c.domain : site.hostname;
  const exp = typeof c.expires === 'number' ? c.expires : typeof c.expirationDate === 'number' ? c.expirationDate : -1;
  return {
    name: c.name,
    value: c.value,
    domain,
    path: typeof c.path === 'string' && c.path ? c.path : '/',
    expires: exp > 0 ? Math.floor(exp) : -1,
    httpOnly: c.httpOnly === true,
    secure: c.secure === true || site.protocol === 'https:',
    sameSite: SAME_SITE[String(c.sameSite ?? '').toLowerCase()] ?? 'Lax',
  };
}

export interface ImportedSession {
  state: SessionState;
  /** Earliest expiry of the site's cookies that have one (when the session stops working). */
  expiresAt: Date | null;
}

/** Read a pasted session for `siteUrl`. Returns the session, or a plain-language problem. */
export function parseSession(input: string, siteUrl: string): ImportedSession | { error: string } {
  let site: URL;
  try {
    site = new URL(siteUrl);
  } catch {
    return { error: 'the page address is not valid' };
  }
  const siteHost = bare(site.hostname);
  const text = input.trim().replace(/^cookie:\s*/i, '');
  if (!text) return { error: 'paste the session first' };

  let cookies: Cookie[] = [];
  let origins: SessionState['origins'] = [];
  if (text.startsWith('{') || text.startsWith('[')) {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return { error: 'the pasted text looks like JSON but could not be read — copy the whole export' };
    }
    const list = Array.isArray(data) ? data : (data as { cookies?: unknown }).cookies;
    if (!Array.isArray(list)) return { error: 'no cookies found in the pasted JSON' };
    cookies = list.map((c) => fromExport(c as ExportedCookie, site)).filter((c): c is Cookie => !!c);
    const o = !Array.isArray(data) ? (data as { origins?: unknown }).origins : undefined;
    if (Array.isArray(o)) {
      origins = o
        .filter((x): x is SessionState['origins'][number] => !!x && typeof (x as { origin?: unknown }).origin === 'string' && Array.isArray((x as { localStorage?: unknown }).localStorage))
        .filter((x) => {
          try {
            return onSite(new URL(x.origin).hostname, siteHost);
          } catch {
            return false;
          }
        });
    }
  } else {
    // A Cookie header: "name=value; name2=value2" (cookies of the site's own host).
    for (const part of text.split(/;\s*/)) {
      const i = part.indexOf('=');
      if (i < 1) continue;
      const c = fromExport({ name: part.slice(0, i).trim(), value: part.slice(i + 1).trim() }, site);
      if (c) cookies.push(c);
    }
  }
  cookies = cookies.filter((c) => onSite(c.domain, siteHost));
  if (!cookies.length && !origins.length) return { error: `no cookies for ${siteHost} in the pasted session — copy them while signed in to that site` };
  const now = Date.now() / 1000;
  const live = cookies.filter((c) => c.expires === -1 || c.expires > now);
  if (!live.length && !origins.length) return { error: 'every cookie in this session has expired — sign in again and copy a fresh session' };
  const ends = live.filter((c) => c.expires > 0).map((c) => c.expires);
  return { state: { cookies: live, origins }, expiresAt: ends.length ? new Date(Math.min(...ends) * 1000) : null };
}

// Where a site sends someone who is not signed in: its own sign-in page or an identity provider.
const SIGN_IN_PATH = /\/(log-?in|sign-?in|signin|auth|sso|oauth2?|session\/new|account\/login|users\/sign_in)(\/|$|\?|\.)/i;
const IDENTITY_PROVIDERS = /(^|\.)(accounts\.google\.com|login\.microsoftonline\.com|login\.live\.com|okta\.com|auth0\.com|appleid\.apple\.com|github\.com\/login)$/i;

/** Does this address look like a sign-in page (the site's own or an identity provider's)? */
export function looksLikeSignIn(url: string): boolean {
  try {
    const u = new URL(url);
    return SIGN_IN_PATH.test(u.pathname) || IDENTITY_PROVIDERS.test(u.hostname);
  } catch {
    return false;
  }
}

/** Open `checkUrl` (a page only the signed-in account can open) with a pasted session inside
 *  `ctx`. It works when the page opens as itself — not a redirect to a sign-in page — without a
 *  login form. */
export async function checkSession(ctx: BrowserContext, checkUrl: string): Promise<LoginOutcome> {
  const t0 = Date.now();
  const page = await ctx.newPage();
  try {
    const res = await page.goto(checkUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    const status = res?.status() ?? 0;
    const at = page.url();
    const formShowing = (await page.locator('input[type="password"]:visible').count()) > 0;
    if (status > 0 && status < 400 && samePage(at, checkUrl) && !formShowing) {
      return { ok: true, landingUrl: at, message: `The saved session works; Proov opened ${at} as the signed-in account.`, ms: Date.now() - t0 };
    }
    return {
      ok: false,
      failure: 'rejected',
      landingUrl: at,
      message: `The saved session did not open ${checkUrl}${samePage(at, checkUrl) ? (status >= 400 ? ` (HTTP ${status})` : ' (it showed a login form)') : `: the site sent Proov to ${new URL(at).origin + new URL(at).pathname}`}. It may have expired — sign in again and paste a fresh session.`,
      ms: Date.now() - t0,
    };
  } catch (e) {
    return { ok: false, failure: 'unreachable', landingUrl: checkUrl, message: `The page could not be opened (${((e as Error).message ?? '').split('\n')[0]}).`, ms: Date.now() - t0 };
  } finally {
    await page.close().catch(() => {});
  }
}

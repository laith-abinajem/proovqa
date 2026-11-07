// Session guard — rules for testing a site while logged in with a customer's test account.
// Three risks that do not exist on public pages (the third, switching the account, is below):
//  1. Ending the session: opening /logout (or clicking "Log out") logs the test account out,
//     and every page after it is tested as a visitor without anyone noticing.
//  2. Changing data with a plain link: logged-in areas often have GET links like
//     /orders/42/cancel or /items/7/delete. A crawler that follows every link would press them.
// Both are matched on whole words of the URL (path + query), so /stain-remover or
// /cancellation-policy are not caught by "remove" or "cancel".

import { SAFE_METHODS } from './network-guard.js';

const SESSION_WORDS = new Set(['logout', 'logoff', 'signout', 'signoff', 'endsession']);
const SESSION_PAIRS = new Set(['log out', 'log off', 'sign out', 'sign off', 'end session']);
const DATA_WORDS = new Set(['delete', 'remove', 'destroy', 'cancel', 'unsubscribe', 'deactivate', 'revoke', 'disconnect', 'purge', 'trash']);
// Where an account works: switching to another moves every later page, and every write, there.
const PLACES = ['workspace', 'organization', 'organisation', 'org', 'account', 'team', 'tenant', 'company', 'branch', 'store', 'business', 'user'];
const plural = (p: string) => (p.endsWith('y') ? `${p.slice(0, -1)}ies` : /(ch|ss)$/.test(p) ? `${p}es` : `${p}s`);
const SWITCH_PLACES = new Set(PLACES.flatMap((p) => [p, plural(p)]));
const SWITCH_VERBS = new Set(['change', 'select', 'set', 'choose']);
// Written to, "current-team" sets the current one; read, it only says which it is.
const WRITE_SWITCH_VERBS = new Set([...SWITCH_VERBS, 'current']);

function addressText(url: string): string {
  let text = url;
  try {
    const u = new URL(url);
    text = u.pathname + ' ' + u.search;
  } catch {
    /* not absolute — use the text as given */
  }
  try {
    text = decodeURIComponent(text);
  } catch {
    /* malformed escape — keep the raw text */
  }
  return text;
}

const wordsIn = (text: string) => text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** True when the address switches the account: "switch" with a place anywhere, impersonating, or one segment that
 *  is only a verb and a place ("change_company", not "change-company-name"). */
function switchesByAddress(text: string, words: string[], method: string): boolean {
  const place = (w: string | undefined) => !!w && SWITCH_PLACES.has(w);
  if (words.some((w) => w === 'impersonate' || w === 'impersonation') || (words.includes('switch') && words.some(place))) return true;
  const verbs = SAFE_METHODS.has(method.toUpperCase()) ? SWITCH_VERBS : WRITE_SWITCH_VERBS;
  return text.split(/[/?&=#\s]+/).some((segment) => {
    const s = wordsIn(segment);
    return s.length === 2 && verbs.has(s[0]!) && place(s[1]);
  });
}

export type LoggedInRisk = 'ends-session' | 'changes-data' | 'switches-account';

/** Why a URL must not be opened while logged in, or null when it is safe to open; `method` is how it is sent. */
export function loggedInUrlRisk(url: string, method = 'GET'): LoggedInRisk | null {
  const text = addressText(url);
  const words = wordsIn(text);
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (SESSION_WORDS.has(w) || SESSION_PAIRS.has(`${w} ${words[i + 1] ?? ''}`)) return 'ends-session';
  }
  if (switchesByAddress(text, words, method)) return 'switches-account';
  return words.some((w) => DATA_WORDS.has(w)) ? 'changes-data' : null;
}

// Control labels that log the user out (English and Arabic).
const SESSION_LABEL = /\b(log ?out|log ?off|sign ?out|sign ?off)\b|تسجيل ال?خروج|^\s*خروج\s*$/i;

/** True when clicking a control with this label would end the session. */
export function endsSession(label: string): boolean {
  return SESSION_LABEL.test(label);
}

// Control labels that take the account to another place (English and Arabic). "Change account settings" stays put:
// an account or a user is switched to only with "switch" or "leave".
const CHANGED = PLACES.filter((p) => p !== 'account' && p !== 'user');
const SWITCH_LABEL = new RegExp(
  String.raw`\b(switch|leave)\b.{0,30}\b(${PLACES.flatMap((p) => [p, plural(p)]).join('|')})\b|\b(change|select) (the |your |a )?(${CHANGED.join('|')})\b|\bimpersonat|(تبديل|تغيير|مغادرة) (الحساب|المؤسسة|مساحة العمل|الفرع|الشركة|الفريق)`,
  'i',
);

/** True when pressing a control with this label would take the account to another workspace or user. */
export function switchesAccount(label: string): boolean {
  return SWITCH_LABEL.test(label);
}

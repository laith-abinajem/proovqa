// Session guard — rules for testing a site while logged in with a customer's test account.
// Two risks that do not exist on public pages:
//  1. Ending the session: opening /logout (or clicking "Log out") logs the test account out,
//     and every page after it is tested as a visitor without anyone noticing.
//  2. Changing data with a plain link: logged-in areas often have GET links like
//     /orders/42/cancel or /items/7/delete. A crawler that follows every link would press them.
// Both are matched on whole words of the URL (path + query), so /stain-remover or
// /cancellation-policy are not caught by "remove" or "cancel".

const SESSION_WORDS = new Set(['logout', 'logoff', 'signout', 'signoff', 'endsession']);
const SESSION_PAIRS = new Set(['log out', 'log off', 'sign out', 'sign off', 'end session']);
const DATA_WORDS = new Set(['delete', 'remove', 'destroy', 'cancel', 'unsubscribe', 'deactivate', 'revoke', 'disconnect', 'purge', 'trash']);

function urlWords(url: string): string[] {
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
  return text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

export type LoggedInRisk = 'ends-session' | 'changes-data';

/** Why a URL must not be opened while logged in, or null when it is safe to open. */
export function loggedInUrlRisk(url: string): LoggedInRisk | null {
  const words = urlWords(url);
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (SESSION_WORDS.has(w) || SESSION_PAIRS.has(`${w} ${words[i + 1] ?? ''}`)) return 'ends-session';
  }
  return words.some((w) => DATA_WORDS.has(w)) ? 'changes-data' : null;
}

// Control labels that log the user out (English and Arabic).
const SESSION_LABEL = /\b(log ?out|log ?off|sign ?out|sign ?off)\b|تسجيل ال?خروج|^\s*خروج\s*$/i;

/** True when clicking a control with this label would end the session. */
export function endsSession(label: string): boolean {
  return SESSION_LABEL.test(label);
}

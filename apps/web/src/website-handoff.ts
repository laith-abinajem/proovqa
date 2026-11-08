// What a visitor brings from Proov's website: the address they want scanned and the language they read it in.
// The address is kept through sign-up and the emailed link and only fills the scan box: a link never starts a scan.
import type { Lang } from './i18n.js';
import { browserStorage } from './storage.js';

const KEY = 'proov.scanTarget';
/** The longest target the API takes (cleanTarget in apps/api). */
const MAX_CHARS = 2000;

/** The website's ?scan= and ?lang= in a page's query, and the query without them. An address with no scheme is a
 *  website's, so it is given https:// (the dashboard scans only http(s) addresses); one too long to scan is dropped. */
export function readHandoff(search: string): { scan: string | null; lang: Lang | null; rest: string } {
  const q = new URLSearchParams(search);
  const typed = q.get('scan')?.trim() || null;
  const address = typed && (/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
  const lang = q.get('lang');
  q.delete('scan');
  q.delete('lang');
  const rest = q.toString();
  return { scan: address && address.length <= MAX_CHARS ? address : null, lang: lang === 'en' || lang === 'ar' ? lang : null, rest: rest ? `?${rest}` : '' };
}

/** What this page was opened with, read once: keepHandoff then takes it out of the address bar. */
export const arrival = typeof window === 'undefined' ? null : readHandoff(window.location.search);

/** Keeps the address to scan for later and takes the website's words out of the address bar. */
export function keepHandoff(): void {
  if (!arrival || (!arrival.scan && !arrival.lang)) return;
  if (arrival.scan) {
    try {
      browserStorage()?.setItem(KEY, arrival.scan);
    } catch (e) {
      console.warn('[proov] the address to scan could not be kept:', e);
    }
  }
  window.history.replaceState(null, '', `${window.location.pathname}${arrival.rest}${window.location.hash}`);
}

/** The address the visitor asked to scan, until a scan starts. */
export function pendingScanTarget(): string {
  return browserStorage()?.getItem(KEY) ?? '';
}

export function scanStarted(): void {
  browserStorage()?.removeItem(KEY);
}

// Times shown in the wrong time zone: an appointment booked for 09:00 in Amman that the page
// shows as 06:00 — the UTC time — because a script printed it with toISOString() or getUTCHours().
// ("Time zone / date entered vs shown" was one of the groups of public reports Proov learned
// from, docs/research/public-issues; planted in the clinic bug zoo.)
//
// The page is opened once more by a visitor in another time zone (Asia/Riyadh, then Asia/Dubai to
// confirm). Its own data says what each time is: a timestamp with its offset in the page
// (<time datetime>, data-* attributes) or in the JSON its API answers. A time shown next to such a
// timestamp that is the UTC clock time — and neither the time the data states nor the visitor's
// — is the page printing UTC. A timestamp given in UTC ("Z") states nothing more than UTC: a site
// whose own time zone is UTC shows it that way on purpose, so that is for review. Reads only. AI-free.

import type { Page, Response } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';
import type { BrowserSession, ContextOptions } from './session.js';

/** A timestamp with a time and an explicit offset ("2026-11-02T09:00:00+03:00", "…Z"). */
export const STAMP = /\b(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})\b/;

/** The visitor of the first look, and the one who confirms. */
export const TZ_VISITORS = ['Asia/Riyadh', 'Asia/Dubai'] as const;

export interface Stamp {
  iso: string;
  /** Text next to it on the page (its element, or the row it is in); empty for one from the API. */
  near: string;
  /** Where it was: an attribute of an element, or an API answer. */
  from: 'page' | 'api';
  where: string;
}

/** "09:00" for a timestamp seen in `timeZone`; the stated offset's own clock time with `stated`. */
export function clockOf(iso: string, timeZone: string | 'stated'): string | null {
  const m = STAMP.exec(iso);
  if (!m) return null;
  if (timeZone === 'stated') return `${m[2]}:${m[3]}`;
  const d = new Date(iso.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
}

/** How a page may write the clock time "06:00": 06:00, 6:00, 6:00 AM, 6:00 ص — not 6:00 PM. */
function patterns(clock: string): RegExp[] {
  const [h, m] = clock.split(':').map(Number) as [number, number];
  const mm = String(m).padStart(2, '0');
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const am = h < 12;
  const half = am ? '(?:a\\.?m\\.?|ص)' : '(?:p\\.?m\\.?|م)';
  return [
    // 24-hour: "06:00" or "6:00", not followed by am/pm (that is the 12-hour reading of another time).
    new RegExp(`(?<![\\d:])0?${h}:${mm}(?![\\d])(?!\\s?(?:[ap]\\.?m|ص|م))`, 'i'),
    new RegExp(`(?<![\\d:])0?${h12}:${mm}\\s?${half}`, 'i'),
  ];
}

const shows = (text: string, clock: string) => patterns(clock).some((re) => re.test(text));

export interface TimeVerdict {
  /** Timestamps the page shows at the UTC clock time instead of the visitor's or its own. */
  utc: { stamp: Stamp; shown: string; visitor: string; stated: string }[];
  /** Timestamps checked (with a time shown next to them, or matched in the page's text). */
  checked: number;
}

/** What one look saw: `stamps` from the page and its API, the page's text, the visitor's zone. */
export function judgeTimes(stamps: Stamp[], pageText: string, visitorTz: string): TimeVerdict {
  const out: TimeVerdict = { utc: [], checked: 0 };
  const seen = new Set<string>();
  for (const s of stamps) {
    if (seen.has(s.iso)) continue;
    seen.add(s.iso);
    const utc = clockOf(s.iso, 'UTC');
    const visitor = clockOf(s.iso, visitorTz);
    const stated = clockOf(s.iso, 'stated');
    // Midnight UTC is usually a date stored as a time: nothing to compare.
    if (!utc || !visitor || !stated || utc === visitor || utc === '00:00') continue;
    // A page timestamp is judged by the text next to it; an API one by the whole page.
    const text = s.from === 'page' ? s.near : pageText;
    const any = [utc, visitor, stated].some((c) => shows(text, c));
    if (!any) continue;
    out.checked++;
    if (shows(text, utc) && !shows(text, visitor) && (stated === utc || !shows(text, stated))) out.utc.push({ stamp: s, shown: utc, visitor, stated });
  }
  return out;
}

/** Timestamps in the page's attributes, with the text next to each (its element, else its row). */
const pageStamps = inPage((source: string): Stamp[] => {
  const re = new RegExp(source);
  const out: Stamp[] = [];
  const name = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''}`;
  for (const el of Array.from(document.querySelectorAll('body *'))) {
    for (const a of Array.from(el.attributes)) {
      if (!/^(datetime|data-|title|content|value)/.test(a.name)) continue;
      const m = re.exec(a.value);
      if (!m) continue;
      let near = (el as HTMLElement).innerText ?? el.textContent ?? '';
      if (!/\d:\d\d/.test(near)) near = ((el.closest('tr, li, [role="row"], article') ?? el.parentElement) as HTMLElement | null)?.innerText ?? near;
      out.push({ iso: m[0], near: near.replace(/\s+/g, ' ').trim().slice(0, 300), from: 'page', where: `${name(el)}[${a.name}]` });
      if (out.length >= 200) return out;
    }
  }
  return out;
});

/** Every timestamp in a JSON answer (at most 200). */
export function apiStamps(json: unknown, where: string, into: Stamp[]): void {
  const walk = (v: unknown, depth: number) => {
    if (into.length >= 200 || depth > 6) return;
    if (typeof v === 'string') {
      const m = STAMP.exec(v);
      if (m && v.length < 40) into.push({ iso: m[0], near: '', from: 'api', where });
    } else if (Array.isArray(v)) for (const x of v.slice(0, 100)) walk(x, depth + 1);
    else if (v && typeof v === 'object') for (const x of Object.values(v as Record<string, unknown>)) walk(x, depth + 1);
  };
  walk(json, 0);
}

interface Look {
  verdict: TimeVerdict;
  stamps: number;
}

async function look(session: BrowserSession, url: string, opts: ContextOptions, timezoneId: string): Promise<Look> {
  const ctx = await session.newContext({ ...opts, timezoneId });
  try {
    const page: Page = await ctx.newPage();
    page.on('dialog', (d) => void d.dismiss().catch(() => {}));
    const fromApi: Stamp[] = [];
    const reads: Promise<void>[] = [];
    page.on('response', (res: Response) => {
      if (!/json/i.test(res.headers()['content-type'] ?? '') || res.request().method() !== 'GET') return;
      const len = Number(res.headers()['content-length'] ?? 0);
      if (len > 500_000) return;
      reads.push(
        res
          .json()
          .then((j) => apiStamps(j, new URL(res.url()).pathname, fromApi))
          .catch(() => {}),
      );
    });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(800);
    await Promise.all(reads);
    const stamps = [...(await page.evaluate(pageStamps, STAMP.source)), ...fromApi];
    const text = await page.evaluate(inPage(() => document.body?.innerText ?? ''));
    return { verdict: judgeTimes(stamps, text, timezoneId), stamps: stamps.length };
  } finally {
    await ctx.close().catch(() => {});
  }
}

export interface TimeZoneResult {
  candidates: DetectorCandidate[];
  /** Timestamps found, and how many had a shown time Proov could compare. */
  stamps: number;
  checked: number;
}

/** The page as a visitor in Riyadh sees it, then — when a time looks like UTC — in Dubai. */
export async function checkTimeZone(session: BrowserSession, url: string, opts: ContextOptions = {}): Promise<TimeZoneResult> {
  const [first, second] = TZ_VISITORS;
  const a = await look(session, url, opts, first);
  const out: TimeZoneResult = { candidates: [], stamps: a.stamps, checked: a.verdict.checked };
  if (!a.verdict.utc.length) return out;
  // From the page's own data with its offset (a page timestamp not in UTC), it is proven by what
  // it states; one stated in UTC only, or from the API alone, needs a second timestamp to count.
  const strong = a.verdict.utc.filter((x) => x.stamp.from === 'page' && x.stated !== x.shown);
  const weak = a.verdict.utc.filter((x) => !strong.includes(x));
  if (!strong.length && weak.length < 2) return out;
  const b = await look(session, url, opts, second).catch(() => null);
  const again = !!b && b.verdict.utc.some((y) => a.verdict.utc.some((x) => x.stamp.iso === y.stamp.iso));
  const e = (strong[0] ?? weak[0])!;
  const n = strong.length || weak.length;
  out.candidates.push({
    detector: 'time-zone',
    ruleId: 'time-shown-in-utc',
    category: 'functional',
    severity: 'S2',
    oracle: 'product',
    deterministic: true,
    reproductions: again ? 2 : 1,
    ...(strong.length ? {} : { needsReview: true }),
    setup: `Set the device's time zone to ${first} (UTC+3)`,
    timezone: first,
    title: 'Times are shown in UTC, not in the visitor’s time',
    locator: e.stamp.where,
    detail: `${e.stamp.from === 'page' ? `"${e.stamp.near.slice(0, 120)}": the page's own data (${e.stamp.where}) says ${e.stamp.iso}` : `The page's API (${e.stamp.where}) gives ${e.stamp.iso}`}, which is ${e.visitor} for a visitor in ${first}${e.stated !== e.visitor && e.stated !== e.shown ? ` and ${e.stated} where it was stated` : ''}; the page shows ${e.shown}, the UTC time${n > 1 ? ` (${n} times like this on the page)` : ''}.`,
  });
  return out;
}

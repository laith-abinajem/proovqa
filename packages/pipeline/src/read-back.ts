// Reading a saved entry back (form testing, after the cases, with "Submit forms with test data"):
// an entry Proov saved through a data form is looked up where the site shows it — the address the
// save answered with, then the form's own page — and what came back is compared with what was
// typed. Each sent entry carries a unique tag (freshEntry), so it is found by the tag even when
// the rest came back changed. "A save that does not stick" and text that comes back changed
// (Arabic turned to "?", quotes or "&" escaped twice, emoji lost) were among the most common bugs
// in the CRM, clinic and dashboard trackers Proov learned from (docs/research/public-issues).
// Only reads (GET); only Proov's own test entries; only on the site itself.

import type { DetectorCandidate } from '@proov/detectors';
import { isOnSite } from '@proov/safety';

type Judgement = Omit<DetectorCandidate, 'detector' | 'locator'>;

/** One place an entry was looked for, and what it showed (null when it could not be read). */
export interface Place {
  /** "the new entry's address https://…/customers/7" or "the form's page https://…/customers".
   *  An address that answers an error (HTTP 4xx/5xx) is a place that could not be read. */
  where: string;
  /** The entry's own address, as the save named it: an entry missing there is a bug. */
  own: boolean;
  texts: string[] | null;
  /** Why it could not be read, when texts is null. */
  why?: string;
}

export interface Sent {
  /** The case the entry came from ("Complete, correct entry"). */
  caseName: string;
  tag: string;
  /** What was typed into the free-text fields that carry the tag. */
  texts: string[];
}

export interface ReadBack {
  /** For the form's note: where the entry was found, or why it was not. */
  note: string;
  judgement?: Judgement;
}

const norm = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

/** The tag as freshEntry wrote it: as is, or in letters for a field that takes letters only. */
export const tagForms = (tag: string) => [tag, tag.replace(/\d/g, (d) => 'abcdefghij'[Number(d)]!)];

/** Every string in a JSON answer (an API's own address for the entry). */
export function stringsOf(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) stringsOf(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) stringsOf(v, out);
  return out;
}

/** What `places` show of the `sent` entry: the same text, changed text, or nothing. */
export function judgeReadBack(sent: Sent, places: Place[], formName: string): ReadBack {
  const tags = tagForms(sent.tag);
  const read = places.filter((p) => p.texts !== null);
  for (const p of read) {
    const texts = p.texts!.map(norm);
    const holding = texts.filter((t) => tags.some((g) => t.includes(g)));
    if (!holding.length) continue;
    const changed = sent.texts.map(norm).filter((s) => !texts.some((t) => t.includes(s)));
    if (!changed.length) return { note: `The saved entry ("${sent.caseName}") reads back unchanged from ${p.where}.` };
    const typed = changed[0]!;
    const came = cut(holding.find((t) => tags.some((g) => t.includes(g)))!, tags, typed.length);
    return {
      note: `The saved entry ("${sent.caseName}") reads back changed from ${p.where}.`,
      judgement: {
        ruleId: 'form-saved-text-changed',
        category: 'functional',
        severity: 'S2',
        oracle: 'product',
        // The stored entry reads the same every time: one reading is the proof.
        deterministic: true,
        reproductions: 1,
        title: `${formName}: saved text comes back changed`,
        detail: `Typed: "${typed}". Shown by ${p.where}: "${came}".`,
      },
    };
  }
  const own = read.find((p) => p.own);
  if (own) {
    return {
      note: `The saved entry ("${sent.caseName}") is not at ${own.where}.`,
      judgement: {
        ruleId: 'form-saved-not-found',
        category: 'functional',
        severity: 'S2',
        oracle: 'product',
        deterministic: false,
        reproductions: 1,
        title: `${formName}: a saved entry is not at the address the site gave`,
        detail: `The site accepted the entry and named its address, but ${own.where} does not show it (looked for "${sent.texts[0] ?? sent.tag}").`,
      },
    };
  }
  const looked = places.map((p) => (p.texts === null ? `${p.where} (${p.why ?? 'could not be read'})` : p.where)).join('; ');
  return { note: `The saved entry ("${sent.caseName}") was not found to read back${looked ? ` — looked at ${looked}` : ''}; many forms keep entries where a visitor cannot see them.` };
}

/** The part of `text` around the tag, about as long as what was typed. */
function cut(text: string, tags: string[], typedLength: number): string {
  const at = Math.max(...tags.map((g) => text.indexOf(g)));
  const tag = tags.find((g) => text.indexOf(g) === at)!;
  const from = Math.max(0, at + tag.length - typedLength - 10);
  return `${from > 0 ? '…' : ''}${text.slice(from, at + tag.length)}`;
}

/** Where to look: the entry's address on this site, then the form's page. It is the entry's
 *  `own` address only when the site named it (a Location header); one Proov made from the
 *  collection and a returned id is only a place to look. */
export function placesFor(resource: string | undefined, named: boolean, formPage: string): { url: string; own: boolean }[] {
  const out: { url: string; own: boolean }[] = [];
  if (resource && isOnSite(resource, formPage)) out.push({ url: resource, own: named });
  if (resource !== formPage) out.push({ url: formPage, own: false });
  return out;
}

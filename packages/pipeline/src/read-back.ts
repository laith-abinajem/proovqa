// Reading a saved entry back (form testing, after the cases, with "Submit forms with test data"):
// an entry Proov saved through a data form is looked up where the site shows it — the address the
// save answered with, then the form's own page — and what came back is compared with what was
// typed. Each sent entry carries a unique tag (freshEntry), so it is found by the tag even when
// the rest came back changed. "A save that does not stick" and text that comes back changed
// (Arabic turned to "?", quotes or "&" escaped twice, emoji lost) were among the most common bugs
// in the CRM, clinic and dashboard trackers Proov learned from (docs/research/public-issues).
// Only reads (GET); only Proov's own test entries; only on the site itself.

import type { DetectorCandidate } from '@proov/detectors';
import { arabicCaseName } from '@proov/report';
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
  /** The values in the page's own form fields, when it has any: an edit page. */
  fields?: string[];
  /** Why it could not be read, when texts is null. */
  why?: string;
}

export interface Sent {
  /** The case the entry came from ("Complete, correct entry"). */
  caseName: string;
  tag: string;
  /** What was typed into the free-text fields that carry the tag. */
  texts: string[];
  /** What was typed into the other fields, for a page that shows the entry back in its form. */
  others?: { label: string; value: string }[];
}

export interface ReadBack {
  /** For the form's note: where the entry was found, or why it was not — in both languages. */
  note: { en: string; ar: string };
  judgement?: Judgement;
  /** The entry was nowhere Proov could look: another saved entry may still be found. */
  nowhere?: true;
}

/** "the new entry's address https://…" / "the form's page https://…" in Arabic; the address stays. */
const whereAr = (where: string) => where.replace(/^the new entry's address /, 'عنوان الإدخال الجديد ').replace(/^the form's page /, 'صفحة النموذج ');

/** One sentence about one read-back, in both languages. */
export function entryNote(
  caseName: string,
  how: 'same' | 'changed' | 'missing' | 'late' | 'failed' | 'nowhere',
  where: string,
  looked = '',
): { en: string; ar: string } {
  const c = `("${caseName}")`;
  const cAr = `("${arabicCaseName(caseName) ?? caseName}")`;
  switch (how) {
    case 'same':
      return { en: `The saved entry ${c} reads back unchanged from ${where}.`, ar: `الإدخال المحفوظ ${cAr} يُقرأ كما كُتب من ${whereAr(where)}.` };
    case 'changed':
      return { en: `The saved entry ${c} reads back changed from ${where}.`, ar: `الإدخال المحفوظ ${cAr} يُقرأ متغيّراً من ${whereAr(where)}.` };
    case 'missing':
      return { en: `The saved entry ${c} is not at ${where}.`, ar: `الإدخال المحفوظ ${cAr} ليس في ${whereAr(where)}.` };
    case 'late':
      return { en: `The saved entry ${c} showed at ${where} only a few seconds after it was saved.`, ar: `ظهر الإدخال المحفوظ ${cAr} في ${whereAr(where)} بعد ثوانٍ من حفظه فقط.` };
    case 'failed':
      return { en: `The saved entry ${c} could not be read back: ${where}.`, ar: `تعذّرت قراءة الإدخال المحفوظ ${cAr}: ${where}.` };
    case 'nowhere':
      return {
        en: `The saved entry ${c} was not found to read back${looked ? ` — looked at ${looked}` : ''}; many forms keep entries where a visitor cannot see them.`,
        ar: `لم يُعثر على الإدخال المحفوظ ${cAr} لقراءته${looked ? ` — بحث Proov في ${whereAr(looked)}` : ''}؛ كثير من النماذج تحفظ الإدخالات حيث لا يراها الزائر.`,
      };
  }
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

const digitsOf = (s: string) => s.replace(/\D/g, '');

/** A field typed and saved that an edit page does not hold. A number compares by its digits, as sites format them. */
function lostField(sent: Sent, place: Place, tags: string[]): { label: string; value: string } | undefined {
  const fields = (place.fields ?? []).map(norm);
  if (!fields.some((f) => tags.some((g) => f.includes(g)))) return undefined;
  return sent.others?.find(({ value }) => {
    const digits = digitsOf(value);
    if (digits.length >= 6 && digits.length * 2 >= value.length) return !fields.some((f) => digitsOf(f).endsWith(digits.slice(-9)));
    return !fields.some((f) => f.toLowerCase().includes(norm(value).toLowerCase()));
  });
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
    if (!changed.length) {
      const lost = lostField(sent, p, tags);
      if (!lost) return { note: entryNote(sent.caseName, 'same', p.where) };
      return {
        note: entryNote(sent.caseName, 'changed', p.where),
        judgement: {
          ruleId: 'form-saved-field-lost',
          category: 'functional',
          severity: 'S2',
          oracle: 'product',
          deterministic: true,
          reproductions: 1,
          title: `${formName}: "${lost.label}" is not saved`,
          detail: `Typed: "${lost.value}". The form at ${p.where} shows the rest of the entry, without it.`,
        },
      };
    }
    const typed = changed[0]!;
    const came = cut(holding.find((t) => tags.some((g) => t.includes(g)))!, tags, typed.length);
    return {
      note: entryNote(sent.caseName, 'changed', p.where),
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
      note: entryNote(sent.caseName, 'missing', own.where),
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
  return { note: entryNote(sent.caseName, 'nowhere', '', looked), nowhere: true };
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

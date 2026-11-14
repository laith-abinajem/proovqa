// Search over a list or table (page pass, after the page checks, before clicking controls).
// A page with a search box and a list of rows (a table, a list, cards) is searched for a word
// taken from one of its own visible rows. That row must still show afterwards; and a search that
// leaves every row exactly as it was, rows without the word included, does nothing. Search and
// filter that give wrong results were the largest gap in the CRM, clinic, restaurant and dashboard
// trackers Proov learned from (docs/research/public-issues). Safety: only typing, Enter and
// a search button; the network guard blocks every first-party write on production. AI-free.

import type { Page } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage, pageText } from './in-page.js';
import { guardNetwork, type NetGuardOptions } from './net-guard.js';

export interface ListSearchResult {
  /** What was searched where, or why nothing was. */
  note: string;
  /** Something was typed into the page's search box: the page is no longer as it loaded. */
  typed: boolean;
  /** A list was searched and what it showed judged; false when there was none to search, or it could not be. */
  searched: boolean;
  candidates: DetectorCandidate[];
}

/** The list the search box is over: where its rows sit, so the same list is read afterwards. */
interface List {
  /** The rows' parent, as a short path of tags and classes. */
  path: string;
  /** The rows' own tag and classes. */
  sig: string;
  rows: string[];
}

interface Found extends List {
  boxLabel: string;
  /** The search button beside the box, when there is one. */
  button: boolean;
}

type Read = { mode: 'find' } | { mode: 'same'; path: string; sig: string } | { mode: 'anywhere'; word: string };

/** In the page: `find` the largest list (three or more visible siblings of the same kind outside
 *  the navigation — table rows, list items, cards sharing a class) and a search box over it,
 *  marking only the box and its button; read the `same` list again; or say whether a word shows
 *  in any list `anywhere` on the page (a search that opens a results page of its own). */
const readList = inPage((how: Read): { list: Found | null; rows: string[]; anywhere: boolean } => {
  const SEARCHY = /search|filter|find|lookup|query|بحث|ابحث|تصفية|فلتر/i;
  // A box that searches one field (a phone, an id, a code) would not find a word from a row.
  const ONE_FIELD = /\bby\b|phone|e-?mail|\bid\b|number|sku|code|zip|postal|رقم|هاتف|جوال|بريد|كود|رمز/i;
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
  };
  const text = (el: Element) => ((el as HTMLElement).innerText || '').trim().replace(/\s+/g, ' ');
  const fold = (s: string) =>
    s
      .normalize('NFKD')
      .replace(/[̀-ًͯ-ٟ]/g, '')
      .toLowerCase();
  const chrome = (el: Element) => !!el.closest('nav, header, footer, aside, [role="navigation"], [role="banner"], [role="contentinfo"], dialog, [role="dialog"]');
  const classes = (el: Element) => (el.getAttribute('class') || '').split(/\s+/).filter(Boolean).sort().join('.');
  const sigOf = (el: Element) => `${el.tagName}.${classes(el)}`;
  const pathOf = (el: Element) => {
    const parts: string[] = [];
    for (let e: Element | null = el, i = 0; e && i < 4; e = e.parentElement, i++) parts.push(sigOf(e));
    return parts.join('<');
  };
  // Header rows (th only) and rows holding inputs (a filter row) are not rows of data.
  const isRow = (k: Element) => !(k.tagName === 'TR' && !k.querySelector('td')) && !k.querySelector('input, select, textarea');

  // Candidate lists: every parent's visible children, grouped by tag and class.
  const lists: { parent: Element; sig: string; items: Element[] }[] = [];
  const parents = new Set<Element>();
  for (const el of Array.from(document.querySelectorAll('body *'))) {
    if (el.parentElement && !parents.has(el.parentElement) && !chrome(el.parentElement)) parents.add(el.parentElement);
  }
  for (const parent of parents) {
    const groups = new Map<string, Element[]>();
    for (const k of Array.from(parent.children)) {
      if (!shown(k) || !isRow(k)) continue;
      groups.set(sigOf(k), [...(groups.get(sigOf(k)) ?? []), k]);
    }
    for (const [sig, items] of groups) lists.push({ parent, sig, items });
  }

  if (how.mode === 'anywhere') {
    const w = fold(how.word);
    return { list: null, rows: [], anywhere: lists.some((l) => l.items.some((k) => fold(text(k)).includes(w))) };
  }
  if (how.mode === 'same') {
    const same = lists.filter((l) => l.sig === how.sig && pathOf(l.parent) === how.path).flatMap((l) => l.items);
    return { list: null, rows: same.map(text).filter((t) => t.length >= 1).map((t) => t.slice(0, 400)), anywhere: false };
  }

  // The largest list of three or more rows with text (text is read only for lists that could win).
  let best: { parent: Element; sig: string; rows: string[] } | null = null;
  for (const l of lists.sort((a, b) => b.items.length - a.items.length)) {
    if (l.items.length < 3 || (best && l.items.length <= best.rows.length)) continue;
    const rows = l.items.map(text).filter((t) => t.length >= 3);
    if (rows.length >= 3 && rows.length > (best?.rows.length ?? 0)) best = { parent: l.parent, sig: l.sig, rows: rows.map((t) => t.slice(0, 400)) };
  }
  if (!best) return { list: null, rows: [], anywhere: false };

  const box = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="search"], [role="searchbox"], input[type="text"], input:not([type])')).find((el) => {
    if (!shown(el) || el.disabled || el.readOnly) return false;
    const label = [el.placeholder, el.getAttribute('aria-label'), el.name, el.id, el.title, el.labels?.[0]?.textContent].filter(Boolean).join(' ');
    return (el.type === 'search' || el.getAttribute('role') === 'searchbox' || SEARCHY.test(label)) && !ONE_FIELD.test(label);
  });
  if (!box) return { list: null, rows: best.rows, anywhere: false };
  box.setAttribute('data-proov-search', '1');
  const scope = box.closest('form') ?? box.parentElement?.parentElement ?? document.body;
  const said = (b: Element) => `${text(b)} ${b.getAttribute('aria-label') ?? ''} ${(b as HTMLInputElement).value ?? ''}`.trim();
  // A button with no words of its own (a magnifier icon) says what it does in its id, title or class, or its icon's class.
  const marked = (b: Element) => [b.id, b.getAttribute('name'), b.getAttribute('title'), b.getAttribute('class'), ...Array.from(b.querySelectorAll('[class]'), (x) => x.getAttribute('class'))].join(' ');
  const buttons = Array.from(scope.querySelectorAll<HTMLElement>('button, input[type="submit"], [role="button"]')).filter(shown);
  const button = buttons.find((b) => SEARCHY.test(said(b)) || (b.getAttribute('type') ?? '') === 'submit') ?? buttons.find((b) => !said(b) && SEARCHY.test(marked(b)));
  button?.setAttribute('data-proov-search-go', '1');
  return {
    list: {
      path: pathOf(best.parent),
      sig: best.sig,
      rows: best.rows,
      boxLabel: (box.placeholder || box.getAttribute('aria-label') || box.name || 'Search').slice(0, 60),
      button: !!button,
    },
    rows: best.rows,
    anywhere: false,
  };
});

const BOX = '[data-proov-search="1"]';
const GO = '[data-proov-search-go="1"]';

const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ًͯ-ٟ]/g, '')
    .toLowerCase();

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'this', 'that', 'none', 'true', 'false', 'null', 'active', 'inactive', 'edit', 'view', 'delete', 'more', 'details', 'open', 'show']);

/** A word from one row that most other rows do not have: searching it must keep that row. Letters
 *  only (Latin or Arabic), four or more; the rarest one wins, from a row other than the first. */
export function pickWord(rows: string[]): { word: string; row: number } | null {
  const wordsOf = (r: string) => new Set((r.match(/[\p{L}]{4,}/gu) ?? []).map(fold).filter((w) => !STOP.has(w)));
  const sets = rows.map(wordsOf);
  let best: { word: string; row: number; in: number } | null = null;
  for (let i = 0; i < rows.length; i++) {
    if (i === 0 && rows.length > 1) continue;
    for (const w of sets[i]!) {
      const n = sets.filter((s) => s.has(w)).length;
      if (n * 2 > rows.length) continue;
      if (!best || n < best.in || (n === best.in && w.length > best.word.length)) best = { word: w, row: i, in: n };
    }
    if (best?.in === 1) break;
  }
  if (!best) return null;
  const chosen = best;
  // Typed as it appears on the page (the row's own spelling and case).
  const typed = (rows[chosen.row]!.match(/[\p{L}]{4,}/gu) ?? []).find((w) => fold(w) === chosen.word) ?? chosen.word;
  return { word: typed, row: chosen.row };
}

/** The verdict after searching `word`: a finding, or null when the search behaved. `anywhere`:
 *  the word shows in some list on the page after the search (a results page of its own). `changedElsewhere`: the
 *  page's text outside the list changed, so the search did something, to a list other than the one read (the list
 *  read may be a folder menu or a board's stage headers beside the records it filters). */
export function judgeSearch(word: string, before: string[], after: string[], anywhere: boolean, boxLabel: string, changedElsewhere = false): Omit<DetectorCandidate, 'reproductions'> | null {
  const has = (r: string) => fold(r).includes(fold(word));
  if (after.some(has) || anywhere) {
    const unchanged = after.length === before.length && after.every((r, i) => r === before[i]);
    const others = before.filter((r) => !has(r)).length;
    if (!unchanged || !others || changedElsewhere) return null;
    return {
      detector: 'list-search',
      ruleId: 'list-search-does-nothing',
      category: 'functional',
      severity: 'S3',
      oracle: 'purpose',
      deterministic: false,
      title: `Searching the list does not narrow it: "${boxLabel}"`,
      locator: BOX,
      detail: `Searched "${word}", a word from one row. All ${before.length} rows stayed as they were, ${others} of them without "${word}".`,
    };
  }
  return {
    detector: 'list-search',
    ruleId: 'list-search-misses-row',
    category: 'functional',
    severity: 'S2',
    oracle: 'product',
    deterministic: false,
    title: `Search does not find a row the list shows: "${boxLabel}"`,
    locator: BOX,
    detail: `Searched "${word}", a word from a row on the page. Before: ${before.length} rows. After: ${after.length ? `${after.length} rows, none with "${word}"` : 'no rows'}.`,
  };
}

interface Searched {
  list: Found;
  word: string;
  after: string[];
  anywhere: boolean;
  changedElsewhere: boolean;
}

async function searchOnce(page: Page, url: string, opts: NetGuardOptions): Promise<Searched | { skip: string; typed: boolean }> {
  const { list } = await page.evaluate(readList, { mode: 'find' } as Read);
  if (!list) return { skip: 'no search box beside a list of rows', typed: false };
  const pick = pickWord(list.rows);
  if (!pick) return { skip: `the rows have no word that only some of them contain (search box "${list.boxLabel}")`, typed: false };
  const guard = await guardNetwork(page, url, opts);
  const textBefore = await pageText(page);
  try {
    const read = async () => (await page.evaluate(readList, { mode: 'same', path: list.path, sig: list.sig } as Read)).rows;
    const unchanged = (rows: string[]) => rows.length === list.rows.length && rows.every((r, i) => r === list.rows[i]);
    const settle = async () => {
      await page.waitForLoadState('domcontentloaded', { timeout: 10_000 });
      await page.waitForTimeout(1500);
    };
    const box = page.locator(BOX).first();
    await box.fill(pick.word, { timeout: 3000 });
    await page.waitForTimeout(1500);
    let after = await read();
    // Some lists search only on Enter, or with their search button.
    if (unchanged(after)) {
      await box.press('Enter', { timeout: 2000 });
      await settle();
      after = await read();
    }
    if (unchanged(after) && list.button && (await page.locator(GO).count())) {
      await page.locator(GO).first().click({ timeout: 2500 });
      await settle();
      after = await read();
    }
    // A search Proov's guard blocked (one sent as a write, on production) cannot be judged.
    if (guard.net.blocked) return { skip: `the search is sent as a write, which Proov does not send on production (search box "${list.boxLabel}")`, typed: true };
    const anywhere = after.length ? false : (await page.evaluate(readList, { mode: 'anywhere', word: pick.word } as Read)).anywhere;
    return { list, word: pick.word, after, anywhere, changedElsewhere: (await pageText(page)) !== textBefore };
  } finally {
    await guard.remove();
  }
}

/** Searches the page's list for a word from one of its rows; a finding is tried once more on a
 *  freshly loaded page before it counts. Leaves the page on whatever the search showed. */
export async function checkListSearch(page: Page, url: string, opts: NetGuardOptions): Promise<ListSearchResult> {
  const first = await searchOnce(page, url, opts);
  if ('skip' in first) return { note: `List search not tested: ${first.skip}.`, typed: first.typed, searched: false, candidates: [] };
  const note = `List search: "${first.list.boxLabel}" searched for "${first.word}" over ${first.list.rows.length} rows.`;
  const verdict = judgeSearch(first.word, first.list.rows, first.after, first.anywhere, first.list.boxLabel, first.changedElsewhere);
  if (!verdict) return { note, typed: true, searched: true, candidates: [] };
  // Once more on a freshly loaded page before it counts as a bug; seen once it stays "needs review".
  const repeated = async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForTimeout(800);
    const again = await searchOnce(page, url, opts);
    return !('skip' in again) && judgeSearch(again.word, again.list.rows, again.after, again.anywhere, again.list.boxLabel, again.changedElsewhere)?.ruleId === verdict.ruleId;
  };
  try {
    return { note, typed: true, searched: true, candidates: [{ ...verdict, reproductions: (await repeated()) ? 2 : 1 }] };
  } catch (e) {
    return { note: `${note} The second try could not run: ${(e as Error).message.split('\n')[0]}.`, typed: true, searched: true, candidates: [{ ...verdict, reproductions: 1 }] };
  }
}

// The same item, two amounts: a list says 120 and the item's own page says 135, or two lists disagree.
// Compared only within what one visitor or one test account sees, as prices can differ per account.

import type { Amount, PageAmounts } from '@proov/detectors';
import { plainWords } from './plain-text.js';

export interface PageForValues {
  url: string;
  role?: string;
  amounts: PageAmounts;
}

export interface ValueDifference {
  label: string;
  /** The page the item links to. */
  href: string;
  role?: string;
  /** Where the item shows one amount. */
  on: string;
  shows: string;
  /** Where it shows another. */
  elsewhere: string;
  showsThere: string;
}

const MAX_DIFFERENCES = 10;

/** Two sets of amounts that say different things, in a currency both show. */
function disagree(a: Amount[], b: Amount[]): { first: Amount; second: Amount } | null {
  for (const currency of new Set(a.map((x) => x.currency))) {
    const mine = a.filter((x) => x.currency === currency);
    const theirs = b.filter((x) => x.currency === currency);
    if (!mine.length || !theirs.length) continue;
    if (!mine.some((x) => theirs.some((y) => Math.abs(x.value - y.value) < 0.005))) return { first: mine[0]!, second: theirs[0]! };
  }
  return null;
}

export function valueDifferences(pages: PageForValues[]): ValueDifference[] {
  const out: ValueDifference[] = [];
  const seen = new Set<string>();
  for (const role of new Set(pages.map((p) => p.role))) {
    const group = pages.filter((p) => p.role === role);
    const byUrl = new Map(group.map((p) => [p.url, p]));
    // A row with no link is known by its name: its own page is the one headed by that name.
    const byHeading = new Map(group.flatMap((p) => (p.amounts.heading ? [[plainWords(p.amounts.heading), p] as const] : [])));
    const add = (label: string, href: string, on: string, shows: Amount, elsewhere: string, showsThere: Amount) => {
      const key = `${role ?? ''} ${href}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ label, href, ...(role ? { role } : {}), on, shows: shows.text, elsewhere, showsThere: showsThere.text });
    };
    // Words that lead to several places ("Book now") are a button's, and name no item, even with one on each page.
    const leadsTo = new Map<string, Set<string>>();
    for (const item of group.flatMap((p) => p.amounts.items)) leadsTo.set(item.label, (leadsTo.get(item.label) ?? new Set()).add(item.href));
    for (const page of group) {
      for (const item of page.amounts.items) {
        const label = (leadsTo.get(item.label)?.size ?? 0) > 1 ? '' : item.label;
        const own = item.href ? byUrl.get(item.href) : byHeading.get(plainWords(item.label));
        const href = item.href || own?.url || '';
        if (own && own !== page) {
          const d = disagree(item.amounts, own.amounts.all);
          if (d) add(label, href, page.url, d.first, own.url, d.second);
        }
        for (const other of group) {
          if (other === page || other === own) continue;
          const same = other.amounts.items.find((i) => (item.href ? i.href === item.href : !i.href && plainWords(i.label) === plainWords(item.label)));
          const d = same && disagree(item.amounts, same.amounts);
          if (d) add(label, href || `name:${item.label}`, page.url, d.first, other.url, d.second);
        }
      }
    }
  }
  return out.slice(0, MAX_DIFFERENCES);
}

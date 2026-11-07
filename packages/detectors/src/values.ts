// Amounts of money on a rendered page, and the item each belongs to: the link in the same table row,
// list entry or card. Comparing them across pages catches a total changed in one place but not another.

import { parse, type HTMLElement } from 'node-html-parser';
import { latinDigits, wordsOf } from './text.js';

export interface Amount {
  value: number;
  currency: string;
  /** As the page shows it. */
  text: string;
}

export interface ItemAmounts {
  /** The link's own words, or the first cell of a row that opens by a click. */
  label: string;
  /** The page the link opens, without its fragment; empty for a row with no link, known by its label. */
  href: string;
  amounts: Amount[];
}

export interface PageAmounts {
  items: ItemAmounts[];
  all: Amount[];
  /** The page's main heading: an item's own page is often headed by its name. */
  heading?: string;
}

const CURRENCIES: [string, string][] = [
  ['SAR', 'SAR'],
  ['SR', 'SAR'],
  ['ر.س', 'SAR'],
  ['ر.س.', 'SAR'],
  ['ريال', 'SAR'],
  ['JOD', 'JOD'],
  ['د.أ', 'JOD'],
  ['AED', 'AED'],
  ['د.إ', 'AED'],
  ['درهم', 'AED'],
  ['KWD', 'KWD'],
  ['د.ك', 'KWD'],
  ['QAR', 'QAR'],
  ['ر.ق', 'QAR'],
  ['BHD', 'BHD'],
  ['OMR', 'OMR'],
  ['EGP', 'EGP'],
  ['ج.م', 'EGP'],
  ['USD', 'USD'],
  ['$', 'USD'],
  ['EUR', 'EUR'],
  ['€', 'EUR'],
  ['GBP', 'GBP'],
  ['£', 'GBP'],
];
const CODE = [...CURRENCIES]
  .map(([c]) => c)
  .sort((a, b) => b.length - a.length)
  .map((c) => c.replace(/[.$]/g, '\\$&'))
  .join('|');
const NUMBER = '\\d[\\d.,]*';
const MONEY = new RegExp(`(?<![A-Za-z\\u0600-\\u06FF\\d.,])(?:(${CODE})\\s?(${NUMBER})|(${NUMBER})\\s?(${CODE}))(?![A-Za-z\\u0600-\\u06FF])`, 'g');
const CURRENCY_OF = new Map(CURRENCIES);

/** 1,234.50 and 1.234,50 are both 1234.5; the last separator is a decimal only with one or two digits after it. */
export function numberOf(text: string): number | null {
  const at = Math.max(text.lastIndexOf(','), text.lastIndexOf('.'));
  const isDecimal = at >= 0 && text.length - at - 1 <= 2 && text.length - at - 1 > 0;
  const whole = (isDecimal ? text.slice(0, at) : text).replace(/[.,]/g, '');
  const value = Number(isDecimal ? `${whole}.${text.slice(at + 1)}` : whole);
  return Number.isFinite(value) && whole !== '' ? value : null;
}

/** The amounts of money in a text, each with its currency. A bare number is not money: it may be a count. */
export function moneyIn(text: string): Amount[] {
  const out: Amount[] = [];
  for (const m of latinDigits(text).matchAll(MONEY)) {
    const code = m[1] ?? m[4]!;
    const value = numberOf((m[2] ?? m[3]!).replace(/[.,]+$/, ''));
    if (value !== null) out.push({ value, currency: CURRENCY_OF.get(code)!, text: m[0].trim() });
  }
  return out;
}

const MAX_ITEM_TEXT = 400;
const MAX_LEVELS = 4;

const destination = (raw: string, pageUrl: string): string | null => {
  try {
    const u = new URL(raw, pageUrl);
    if (u.origin !== new URL(pageUrl).origin) return null;
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
};

/** The amounts in a link's own row, entry or card: the nearest box holding any, short of a list or a menu. */
function amountsAround(link: HTMLElement, pageUrl: string): Amount[] {
  let box = link.parentNode as HTMLElement | null;
  for (let level = 0; box && level < MAX_LEVELS; level++) {
    const text = wordsOf(box);
    if (text.length > MAX_ITEM_TEXT) return [];
    const destinations = new Set(box.querySelectorAll('a[href]').map((a) => destination(a.getAttribute('href') ?? '', pageUrl)));
    if (destinations.size > 2) return [];
    const amounts = moneyIn(text);
    if (amounts.length) return amounts;
    box = box.parentNode as HTMLElement | null;
  }
  return [];
}

/** A rendered page's amounts: everything it shows, and what each link's own row, entry or card says. */
export function amountsOf(html: string, pageUrl: string): PageAmounts {
  const root = parse(html);
  for (const hidden of root.querySelectorAll('script, style, noscript, template, [hidden], [aria-hidden="true"]')) hidden.remove();
  const main = root.querySelector('main') ?? root.querySelector('body') ?? root;
  const items = new Map<string, ItemAmounts>();
  for (const link of main.querySelectorAll('a[href]')) {
    const href = destination(link.getAttribute('href') ?? '', pageUrl);
    if (!href || href === destination(pageUrl, pageUrl)) continue;
    const amounts = amountsAround(link, pageUrl);
    if (!amounts.length) continue;
    const label = link.text.replace(/\s+/g, ' ').trim() || link.getAttribute('aria-label') || link.querySelector('img')?.getAttribute('alt') || '';
    const seen = items.get(href);
    if (!seen) items.set(href, { label, href, amounts });
    else if (label.length > seen.label.length) seen.label = label;
  }
  // A row that opens by a click has no link: its first cell names the item.
  for (const row of main.querySelectorAll('tr')) {
    if (row.querySelector('a[href]') || row.querySelector('th')) continue;
    const cells = row.querySelectorAll('td');
    const label = cells.length >= 2 ? wordsOf(cells[0]!).trim() : '';
    if (!label || moneyIn(label).length || items.has(`name:${label}`)) continue;
    const amounts = moneyIn(wordsOf(row));
    if (amounts.length) items.set(`name:${label}`, { label, href: '', amounts });
  }
  const heading = main.querySelector('h1');
  return { items: [...items.values()], all: moneyIn(wordsOf(main)), ...(heading ? { heading: wordsOf(heading).trim() } : {}) };
}

// Searching a page's own list for a word from one of its rows, on real pages: a search that works
// (in the page, on the server, in Arabic) gives nothing; one that loses the row, or does nothing,
// is reported, confirmed on a second load.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkListSearch, judgeSearch, pickWord } from './list-search.js';
import { BrowserSession } from './session.js';

const PEOPLE = [
  ['Ahmad Saleh', 'Amman'],
  ['Mona Haddad', 'Irbid'],
  ['Omar Khalil', 'Zarqa'],
  ['Lina Nasser', 'Aqaba'],
];
const table = (rows: string[][]) => `<table><thead><tr><th>Name</th><th>City</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</tbody></table>`;
const html = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Customers</title></head><body><nav><ul><li>Home</li><li>Customers</li><li>Invoices</li><li>Settings</li></ul></nav><main>${body}</main></body></html>`;
const filterScript = (match: string) => `<script>
document.getElementById('q').addEventListener('input', (e) => {
  const q = e.target.value;
  for (const tr of document.querySelectorAll('tbody tr')) tr.style.display = (${match}) ? '' : 'none';
});
</script>`;

const PAGES: Record<string, string> = {
  // Filters as you type, ignoring case.
  '/works': html(`<input id="q" type="search" placeholder="Search customers">${table(PEOPLE)}${filterScript("tr.innerText.toLowerCase().includes(q.toLowerCase())")}`),
  // Lower-cases the query but not the rows: a word as the list writes it finds nothing.
  '/loses-row': html(`<input id="q" type="search" placeholder="Search customers">${table(PEOPLE)}${filterScript("tr.innerText.includes(q.toLowerCase())")}`),
  // A search box wired to nothing.
  '/dead': html(`<input type="search" placeholder="Search customers">${table(PEOPLE)}`),
  // Arabic list, filtered as you type.
  '/arabic': html(
    `<input id="q" type="search" placeholder="ابحث عن عميل">${table([
      ['أحمد صالح', 'عمّان'],
      ['منى حداد', 'إربد'],
      ['عمر خليل', 'الزرقاء'],
      ['لينا ناصر', 'العقبة'],
    ])}${filterScript('tr.innerText.includes(q)')}`,
  ),
  // A box in no form, searched only by an icon button that says what it does in its id and its icon.
  '/icon-button': html(
    `<input type="text" id="search_product" placeholder="Search Product"><button type="button" id="submit_search"><i class="fa fa-search"></i></button>${table(PEOPLE)}<script>document.getElementById('submit_search').onclick = () => { location = '/server?q=' + document.getElementById('search_product').value; };</script>`,
  ),
  // A mailbox: the folder menu is the longest list, and the search filters the messages beside it.
  '/folders': html(
    `<input id="q" type="search" placeholder="Search mailbox"><ul class="folders"><li>Inbox</li><li>Sent</li><li>Drafts</li><li>Archive</li><li>Trash</li></ul><div class="mails"><div class="mail">Ahmad Saleh, invoice for May</div><div class="mail">Mona Haddad, a new booking</div><div class="mail">Omar Khalil, the quote</div></div><script>document.getElementById('q').addEventListener('input', (e) => { for (const m of document.querySelectorAll('.mail')) m.style.display = m.innerText.toLowerCase().includes(e.target.value.toLowerCase()) ? '' : 'none'; });</script>`,
  ),
  // No search box: nothing to test.
  '/no-box': html(table(PEOPLE)),
};

let server: Server;
let base = '';
const session = new BrowserSession();

beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    // The server searches: a GET form whose answer is the filtered page.
    if (u.pathname === '/server') {
      const q = (u.searchParams.get('q') ?? '').toLowerCase();
      const rows = PEOPLE.filter((p) => p.join(' ').toLowerCase().includes(q));
      return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html(`<form action="/server"><input name="q" placeholder="Search" value="${q}"><button>Search</button></form>${table(rows)}`));
    }
    const page = PAGES[u.pathname];
    if (!page) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  server.close();
});

async function run(path: string) {
  const ctx = await session.newContext({ allowPrivate: true });
  try {
    const page = await ctx.newPage();
    await page.goto(base + path, { waitUntil: 'domcontentloaded' });
    return await checkListSearch(page, page.url(), { envType: 'production', allowPrivate: true });
  } finally {
    await ctx.close();
  }
}

describe('the word to search', () => {
  it('is the rarest word of a row past the first, as the row spells it', () => {
    expect(pickWord(['Ahmad Saleh Amman', 'Mona Haddad Irbid', 'Omar Khalil Zarqa'])).toEqual({ word: 'Haddad', row: 1 });
    // A word most rows share says nothing about the search.
    expect(pickWord(['Paid Paid', 'Paid Paid', 'Paid Paid'])).toBeNull();
    expect(pickWord(['منى حداد', 'عمر خليل', 'لينا ناصر'])?.word).toMatch(/^[؀-ۿ]+$/);
  });

  it('a row found on a results page of its own is not a miss', () => {
    expect(judgeSearch('Haddad', ['Ahmad', 'Mona Haddad', 'Omar'], [], true, 'Search')).toBeNull();
    expect(judgeSearch('Haddad', ['Ahmad', 'Mona Haddad', 'Omar'], [], false, 'Search')?.ruleId).toBe('list-search-misses-row');
  });

  it('a list that stayed while the page changed elsewhere is not a search that does nothing', () => {
    const rows = ['Inbox', 'Sent', 'Drafts'];
    expect(judgeSearch('Sent', rows, rows, false, 'Search mailbox')?.ruleId).toBe('list-search-does-nothing');
    expect(judgeSearch('Sent', rows, rows, false, 'Search mailbox', true)).toBeNull();
  });
});

describe('list search on a page', () => {
  it('a search that works, in the page or on the server, in English or Arabic, by Enter or an icon button, gives nothing', async () => {
    for (const path of ['/works', '/server', '/arabic', '/icon-button']) {
      const r = await run(path);
      expect(r.candidates, path).toEqual([]);
      expect(r.note, path).toMatch(/^List search: ".+" searched for ".+" over 4 rows\.$/);
    }
  }, 120_000);

  it('a search that loses the row it was given is a bug, seen twice', async () => {
    const r = await run('/loses-row');
    expect(r.candidates).toHaveLength(1);
    expect(r.candidates[0]).toMatchObject({
      ruleId: 'list-search-misses-row',
      reproductions: 2,
      title: 'Search does not find a row the list shows: "Search customers"',
      detail: 'Searched "Haddad", a word from a row on the page. Before: 4 rows. After: no rows.',
    });
  }, 90_000);

  it('a search box that does nothing is reported; a page without one is not tested', async () => {
    const dead = await run('/dead');
    expect(dead.candidates.map((c) => [c.ruleId, c.reproductions])).toEqual([['list-search-does-nothing', 2]]);
    expect(dead.searched).toBe(true);
    expect(dead.candidates[0]!.detail).toBe('Searched "Haddad", a word from one row. All 4 rows stayed as they were, 3 of them without "Haddad".');
    // The folder menu stays as the messages beside it are filtered: the search works.
    const folders = await run('/folders');
    expect(folders.candidates).toEqual([]);
    expect(folders.note).toMatch(/over 5 rows\.$/);
    const none = await run('/no-box');
    expect(none).toEqual({ note: 'List search not tested: no search box beside a list of rows.', typed: false, searched: false, candidates: [] });
  }, 90_000);
});

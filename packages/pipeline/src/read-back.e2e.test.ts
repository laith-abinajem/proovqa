// End to end: after "Submit forms with test data", the entries Proov saved are read back where the
// site shows them. A site that keeps them as typed gives nothing; one that escapes text twice, or
// whose new-entry address does not show the entry, is reported; one that keeps entries out of
// sight is only noted. Needs Chromium.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { BrowserSession } from '@proov/browser';
import { arabicDetail, arabicTitle } from '@proov/report';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testForms } from './forms.js';
import { judgeReadBack, placesFor } from './read-back.js';

type Entry = { name: string; notes: string };
const stores: Record<string, Entry[]> = { good: [], double: [], lost: [], hidden: [] };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body><main>${body}</main></body></html>`;
const FORM = (site: string) =>
  `<h1>Customers</h1><form method="post" action="/${site}/customers"><label>Name * <input name="name" required></label><label>Notes <textarea name="notes"></textarea></label><button>Add customer</button></form>`;

let server: Server;
let base = '';
const session = new BrowserSession();

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (s: string, status = 200) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(s);
    const [, site = '', , id] = (req.url ?? '').split('?')[0]!.split('/');
    const store = stores[site];
    if (!store) return html('', 404);
    // How each site shows text: escaped once (right), or twice (the bug).
    const show = (s: string) => (site === 'double' ? esc(esc(s)) : esc(s));
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const f = new URLSearchParams(body);
        store.push({ name: f.get('name') ?? '', notes: f.get('notes') ?? '' });
        if (site === 'hidden') return html(page('Thanks', '<p role="status">Thanks, saved.</p>'));
        res.writeHead(303, { location: `/${site}/customers/${store.length}` }).end();
      });
      return;
    }
    if (id) {
      const e = store[Number(id) - 1];
      // The lost site's entry page never shows the entry.
      if (!e || site === 'lost') return html(page('Customer', '<h1>Customer</h1><p>Saved.</p>'));
      return html(page(e.name, `<h1>${show(e.name)}</h1><p>${show(e.notes)}</p>`));
    }
    const list = site === 'hidden' || site === 'lost' ? '' : `<ul>${store.map((e) => `<li>${show(e.name)}</li>`).join('')}</ul>`;
    return html(page('Customers', `${FORM(site)}${list}`));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  server.close();
});

const run = (site: string) =>
  testForms([{ url: `${base}/${site}/customers` }], {
    submit: true,
    email: 'qa@proovqa.com',
    maxForms: 1,
    contextFor: () => session.newContext({ allowPrivate: true }),
    saveShot: async () => null,
  });

describe('reading saved entries back', () => {
  it('a lost field is named', () => {
    const place = [{ where: "the form's page https://a.test/c/1/edit", own: true, texts: ['Proov Test c5ab1'], fields: ['Proov Test c5ab1'] }];
    const sent = { caseName: 'Complete, correct entry', tag: 'c5ab1', texts: ['Proov Test c5ab1'] };
    const lost = judgeReadBack({ ...sent, others: [{ label: 'Phone', value: '+12025550123' }] }, place, 'Form');
    expect(lost.judgement).toMatchObject({ ruleId: 'form-saved-field-lost' });
    expect(lost.judgement?.detail).toContain('+12025550123');
  });

  it('judges what came back: the same, changed, missing at its own address, or nowhere to look', () => {
    const sent = { caseName: 'Arabic, emoji and quotes', tag: 'c5ab1', texts: [`Proov Test — اختبار بروف 🙂 O'Brien & "Co" c5ab1`] };
    const F = 'Form "Add customer" on /c';
    const at = (texts: string[] | null, own = true) => [{ where: 'the new entry’s address https://a.test/c/1', own, texts }];
    expect(judgeReadBack(sent, at([`<x> Proov Test — اختبار بروف 🙂 O'Brien & "Co" c5ab1 </x>`]), F).judgement).toBeUndefined();
    // The tag in letters (a field that takes letters only) finds it too.
    expect(judgeReadBack({ ...sent, tag: 'c5ab1', texts: ['Proov Test cfabb'] }, at(['Proov Test cfabb']), F).judgement).toBeUndefined();
    expect(judgeReadBack(sent, at([`Proov Test — ????? ???? ? O'Brien & "Co" c5ab1`]), F).judgement?.ruleId).toBe('form-saved-text-changed');
    expect(judgeReadBack(sent, at(['Customer']), F).judgement?.ruleId).toBe('form-saved-not-found');
    // Not at the form's page is no proof: many forms keep entries out of sight.
    expect(judgeReadBack(sent, at(['Customers'], false), F).judgement).toBeUndefined();
    expect(judgeReadBack(sent, at(null), F).note.en).toContain('was not found to read back');
    // An address that answers an error could not be read: no proof either way.
    const unreadable = judgeReadBack(sent, [{ where: "the new entry's address https://a.test/c/1", own: true, texts: null, why: 'HTTP 404' }], F);
    expect(unreadable.judgement).toBeUndefined();
    expect(unreadable.note.en).toBe(
      'The saved entry ("Arabic, emoji and quotes") was not found to read back — looked at the new entry\'s address https://a.test/c/1 (HTTP 404); many forms keep entries where a visitor cannot see them.',
    );
    expect(unreadable.note.ar).toContain('عنوان الإدخال الجديد https://a.test/c/1 (HTTP 404)');
  });

  it("an address the site named is the entry's own; one made from a returned id is only a place to look", () => {
    expect(placesFor('https://a.test/c/7', true, 'https://a.test/c')).toEqual([
      { url: 'https://a.test/c/7', own: true },
      { url: 'https://a.test/c', own: false },
    ]);
    expect(placesFor('https://a.test/api/c/7', false, 'https://a.test/c')[0]).toEqual({ url: 'https://a.test/api/c/7', own: false });
    // Another site's address is never opened.
    expect(placesFor('https://other.test/c/7', true, 'https://a.test/c')).toEqual([{ url: 'https://a.test/c', own: false }]);
  });

  it('a site that keeps entries as typed gives nothing', async () => {
    const r = await run('good');
    expect(r.candidates.filter((c) => c.candidate.ruleId.startsWith('form-saved-'))).toEqual([]);
    expect(r.reports[0]!.note).toContain('The saved entry ("Arabic, emoji and quotes") reads back unchanged from the new entry\'s address');
    // One read-back per form: the Arabic entry, found at its own address — the form's page is not loaded.
    expect(r.reports[0]!.note).not.toContain('"Complete, correct entry"');
    expect(r.reports[0]!.note).not.toContain("the form's page");
    expect(r.reports[0]!.noteAr).toContain('يُقرأ كما كُتب');
    expect(r.reports[0]!.readBack).toBe(1);
  }, 120_000);

  it('text escaped twice is reported with what was typed and what came back, in English and Arabic', async () => {
    const r = await run('double');
    const changed = r.candidates.filter((c) => c.candidate.ruleId === 'form-saved-text-changed');
    expect(changed).toHaveLength(1);
    const c = changed[0]!.candidate;
    expect(c.locator).toBe('Form "Add customer" on /double/customers — Arabic, emoji and quotes, read back');
    expect(c.detail).toMatch(/^Typed: "Proov Test — اختبار بروف 🙂 O'Brien & "Co" c\w+"\. Shown by the new entry's address http:\/\/127\.0\.0\.1:\d+\/double\/customers\/\d+: ".*O&#39;Brien &amp; &quot;Co&quot; c\w+"\.$/);
    expect(arabicTitle(c.ruleId, c.title)).toMatch(/[ء-ي]/);
    expect(arabicDetail(c.ruleId, c.detail!)).toContain('O&#39;Brien');
  }, 120_000);

  it('an entry missing at the address the site gave is reported, seen twice; out of sight is only noted', async () => {
    const lost = await run('lost');
    const missing = lost.candidates.filter((c) => c.candidate.ruleId === 'form-saved-not-found');
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.every((m) => m.candidate.reproductions === 2)).toBe(true);
    const hidden = await run('hidden');
    expect(hidden.candidates.filter((c) => c.candidate.ruleId.startsWith('form-saved-'))).toEqual([]);
    expect(hidden.reports[0]!.note).toContain('was not found to read back — looked at the form\'s page');
    // Saved, but found nowhere to read back: it was not read back.
    expect(hidden.reports[0]!.readBack ?? 0).toBe(0);
  }, 180_000);
});

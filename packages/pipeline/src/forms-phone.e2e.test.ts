// End to end: each form once more on a phone. A booking form works on a computer, but on a
// phone a promotion bar fixed over the lower half of the screen covers the fields being typed in
// and the submit button; a contact form works on both. Nothing is sent on the phone. Needs
// Chromium (no database).

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { BrowserSession, PHONE } from '@proov/browser';
import { arabicDetail, arabicTitle } from '@proov/report';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testForms } from './forms.js';

const posts: string[] = [];
let server: Server;
let base = '';
const session = new BrowserSession();

const doc = (body: string, css = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title><style>body{margin:0;font:16px/1.4 sans-serif} form{padding:16px} label{display:block;margin:8px 0} ${css}</style></head><body>${body}</body></html>`;
const fields = '<label>Name <input name="name" required></label><label>Email <input type="email" name="email" required></label>';

const PAGES: Record<string, string> = {
  '/book': doc(
    `<h1>Book a visit</h1><div style="height:420px">Opening hours and prices.</div><form method="post" action="/book">${fields}<button>Book now</button></form><div class="promo">Download our app — 20% off</div>`,
    '.promo{display:none} @media (max-width:600px){.promo{display:block;position:fixed;left:0;right:0;bottom:0;height:70vh;background:#fd0}}',
  ),
  '/contact': doc(`<h1>Contact</h1><form method="post" action="/contact">${fields}<button>Send</button></form>`),
};

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.method !== 'GET') {
      posts.push(`${req.method} ${req.url}`);
      return res.writeHead(200, { 'content-type': 'text/html' }).end(doc('<p role="status">Thanks</p>'));
    }
    const page = PAGES[req.url ?? ''];
    res.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(page ?? doc('<p>Not found</p>'));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  server.close();
});

const run = (path: string) =>
  testForms([{ url: `${base}${path}` }], {
    submit: false,
    email: 'qa@proovqa.com',
    maxForms: 1,
    contextFor: (t) => session.newContext({ allowPrivate: true, ...(t.phone ? { viewport: PHONE, mobile: true } : {}) }),
    saveShot: async () => null,
  });

describe('forms on a phone (end to end)', () => {
  it('a form a phone-only bar covers: the keyboard hides its fields, and it cannot be sent — confirmed, with a picture', async () => {
    const r = await run('/book');
    expect(r.reports[0]!.phone).toEqual({ result: 'problem' });
    const found = r.candidates.map((c) => c.candidate);
    const cantSend = found.find((c) => c.ruleId === 'mobile-form-cant-send');
    expect(cantSend).toMatchObject({ severity: 'S2', reproductions: 2, viewport: 'mobile', title: 'Form "Book now" on /book: the form cannot be sent on a phone' });
    expect(cantSend!.detail).toContain('<div class="promo">');
    expect(cantSend!.shot?.length).toBeGreaterThan(1000);
    expect(found.find((c) => c.ruleId === 'mobile-keyboard-hides-field')).toMatchObject({ reproductions: 2, title: 'Form "Book now" on /book: the phone keyboard hides "Name"' });
    // Both read in Arabic.
    for (const c of found.filter((x) => x.ruleId.startsWith('mobile-'))) {
      expect(arabicTitle(c.ruleId, c.title), c.title).not.toBeNull();
      expect(arabicDetail(c.ruleId, c.detail ?? ''), c.detail).not.toBeNull();
    }
    expect(posts, 'nothing is sent, on a computer or a phone').toEqual([]);
  }, 300_000);

  it('a form that works on a phone too', async () => {
    const r = await run('/contact');
    expect(r.reports[0]!.phone).toEqual({ result: 'ok' });
    expect(r.candidates.filter((c) => c.candidate.ruleId.startsWith('mobile-'))).toEqual([]);
  }, 300_000);
});

// Phones, by touch: the menu, sliders and the on-screen keyboard — each on a page that has the
// bug and on pages that only look like it.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findForms } from './forms.js';
import { checkPhone, keyboardFindings, keyboardHides, PHONE } from './phone.js';
import { BrowserSession } from './session.js';

const doc = (body: string, head = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>t</title><style>body{margin:0;font:16px/1.4 sans-serif;background:#fff}${head}</style></head><body>${body}</body></html>`;

const LINKS = '<a href="/a">Products</a> <a href="/b">Pricing</a> <a href="/c">About us</a> <a href="/d">Contact</a>';
/** Desktop: the links in a row. Phone (under 600px): hidden until the nav gets class "open". */
const COLLAPSING = 'nav .links{display:flex;gap:12px} @media (max-width:600px){nav .links{display:none} nav.open .links{display:block}} nav .links a{display:block;padding:8px}';
const content = '<main style="padding:16px">' + Array.from({ length: 20 }, (_, i) => `<p>Paragraph ${i} of the page.</p>`).join('') + '</main>';
const toggleScript = (body: string) => `<script>document.getElementById('t').addEventListener('click', () => { ${body} })</script>`;
const TUTORIAL =
  '<div class="TourTipDisabledArea" style="position:absolute;left:0;top:0;width:100%;height:3000px;z-index:9"></div><div class="TourTip" style="position:fixed;bottom:20px;left:20px;z-index:10;background:#fff">Click start to begin the tutorial <button>Start</button></div>';

const slides = (n: number) => Array.from({ length: n }, (_, i) => `<div class="slide" style="flex:0 0 100%;height:120px;background:hsl(${i * 70},60%,70%)">Slide ${i + 1}</div>`).join('');
const track = (extra = '') => `<div class="carousel" style="width:300px;overflow:hidden;margin:20px"><div class="track" style="display:flex;transition:none" ${extra}>${slides(4).replace(/class="slide"/g, 'class="carousel-item"')}</div></div>`;

const PAGES: Record<string, string> = {
  // ---- the menu ----
  '/menu-ok': doc(`<nav><button id="t" aria-expanded="false" aria-label="Menu">☰</button><div class="links">${LINKS}</div></nav>${content}${toggleScript("const n = document.querySelector('nav'); n.classList.toggle('open'); this.setAttribute('aria-expanded', n.classList.contains('open'))")}`, COLLAPSING + ' @media (min-width:601px){#t{display:none}}'),
  '/menu-dead': doc(`<nav><button id="t" aria-label="Menu">☰</button><div class="links">${LINKS}</div></nav>${content}${toggleScript('')}`, COLLAPSING),
  '/menu-missing': doc(`<nav><div class="links">${LINKS}</div></nav>${content}`, COLLAPSING),
  '/menu-behind': doc(
    `<nav><button id="t" aria-label="Menu">☰</button><div class="links" style="position:absolute;top:40px;left:0;right:0;background:#eee">${LINKS}</div></nav><main style="position:relative;z-index:5;background:#fff;padding:16px">${'<p>Page text.</p>'.repeat(30)}</main>${toggleScript("document.querySelector('nav').classList.toggle('open')")}`,
    COLLAPSING,
  ),
  '/menu-stuck': doc(`<nav><button id="t" aria-label="Menu">☰</button><div class="links">${LINKS}</div></nav>${content}${toggleScript("document.querySelector('nav').classList.add('open')")}`, COLLAPSING),
  // A column of related links beside the article, hidden on phones: not the site's menu.
  '/menu-article': doc(
    `<nav><div class="links" style="display:flex;flex-wrap:wrap;gap:8px">${LINKS}</div></nav><div style="display:flex"><article style="flex:1">${content}</article><aside class="related"><a href="/r1">Related one</a> <a href="/r2">Related two</a> <a href="/r3">Related three</a> <a href="/r4">Related four</a> <a href="/r5">Related five</a></aside></div>`,
    '@media (max-width:600px){.related{display:none}} .related a{display:block}',
  ),
  // An app whose menu is its side bar (no nav element): on a phone the side bar folds away and its button is dead.
  '/app-sidebar': doc(
    `<div style="display:flex"><aside class="sidebar" style="width:200px;min-height:100vh;background:#f4f4f4"><a href="/a">Dashboard</a><a href="/b">Customers</a><a href="/c">Invoices</a><a href="/d">Settings</a></aside><div style="flex:1"><div class="top"><button aria-label="Open sidebar">☰</button></div>${content}</div></div>`,
    '.sidebar a{display:block;padding:8px} @media (max-width:600px){.sidebar{display:none}} @media (min-width:601px){.top button{display:none}}',
  ),
  '/menu-fits': doc(`<nav><div class="links" style="display:flex;flex-wrap:wrap;gap:8px">${LINKS}</div></nav>${content}`),
  // A site tutorial's clear layer over the whole page until it is started: over a menu shown as it is, and over a working menu button.
  '/menu-under-tutorial': doc(`<nav><button id="t" aria-label="Menu">☰</button><div class="links">${LINKS}</div></nav>${content}${TUTORIAL}`, 'nav .links a{display:block;padding:8px}'),
  '/menu-button-under-tutorial': doc(`<nav><button id="t" aria-label="Menu">☰</button><div class="links">${LINKS}</div></nav>${content}${TUTORIAL}${toggleScript("document.querySelector('nav').classList.toggle('open')")}`, COLLAPSING),
  // ---- sliders ----
  '/slider-snap': doc(`<div class="row" style="display:flex;overflow-x:auto;scroll-snap-type:x mandatory;width:300px;margin:20px">${slides(4).replace(/flex:0 0 100%/g, 'flex:0 0 100%;scroll-snap-align:start')}</div>`),
  '/slider-js': doc(
    `${track('id="tr"')}<script>let i=0,x0=0;const t=document.getElementById('tr');const c=t.parentElement;c.addEventListener('touchstart',e=>{x0=e.touches[0].clientX});c.addEventListener('touchend',e=>{const dx=e.changedTouches[0].clientX-x0;if(dx<-30)i=Math.min(3,i+1);if(dx>30)i=Math.max(0,i-1);t.style.transform='translateX('+(-300*i)+'px)'})</script>`,
  ),
  '/slider-arrows': doc(`${track('id="tr"')}<button class="carousel-control-next" aria-label="Next slide" onclick="document.getElementById('tr').style.transform='translateX(-300px)'">›</button>`),
  '/slider-stuck': doc(track()),
  '/slider-under-tutorial': doc(`${track('id="tr"')}<button class="carousel-control-next" aria-label="Next slide" onclick="document.getElementById('tr').style.transform='translateX(-300px)'">›</button>${TUTORIAL}`),
  '/slider-autoplay': doc(`${track('id="tr"')}<script>let i=0;setInterval(()=>{i=(i+1)%4;document.getElementById('tr').style.transform='translateX('+(-300*i)+'px)'},700)</script>`),
  // ---- the on-screen keyboard ----
  '/kb-ok': doc(`${content}<form style="padding:16px"><label>Name <input name="name"></label><label>Email <input type="email" name="email"></label><button type="submit">Send</button></form>${content}`),
  '/kb-bar': doc(`${content}<form style="padding:16px"><label>Name <input name="name"></label><label>Email <input type="email" name="email"></label><button type="submit">Send</button></form>${content}<div class="chat-bar" style="position:fixed;left:0;right:0;bottom:0;height:300px;background:#123;color:#fff">Chat with us</div>`),
  '/kb-cookies': doc(`${content}<form style="padding:16px"><label>Name <input name="name"></label><label>Email <input type="email" name="email"></label><button type="submit">Send</button></form>${content}<div id="cc-window" style="position:fixed;left:0;right:0;bottom:0;height:300px;background:#123;color:#fff">We use cookies to improve the site. <a href="/cookies">Cookie Policy</a> <button>Accept cookies</button></div>`),
  '/kb-locked': doc(
    `<form class="sheet" style="position:fixed;inset:0;overflow:hidden;padding:12px;margin:0">${Array.from({ length: 9 }, (_, i) => `<p style="margin:0 0 12px"><label>Field ${i + 1} <input name="f${i}"></label></p>`).join('')}<p style="height:420px">Terms and conditions …</p><button type="submit">Save</button></form>`,
    'html,body{overflow:hidden;height:100%} .sheet input{display:block;width:90%;height:40px}',
  ),
};

let server: Server;
let base = '';
const session = new BrowserSession();

beforeAll(async () => {
  server = createServer((req, res) => {
    const page = PAGES[req.url ?? ''];
    res.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(page ?? doc('<p>Other page</p>'));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  server.close();
});

const phone = (path: string) => checkPhone(session, `${base}${path}`, { allowPrivate: true });

describe('the menu on a phone', () => {
  it('a menu button that opens and closes the menu is fine; so is a menu that fits', async () => {
    const ok = await phone('/menu-ok');
    expect([ok.menu, ok.candidates, ok.checkErrors]).toEqual(['opens', [], []]);
    expect((await phone('/menu-fits')).menu).toBe('shown');
    const article = await phone('/menu-article');
    expect([article.menu, article.candidates]).toEqual(['shown', []]);
  }, 120_000);

  it('a menu button that does nothing, confirmed on a fresh load', async () => {
    const r = await phone('/menu-dead');
    expect(r.candidates).toEqual([expect.objectContaining({ ruleId: 'mobile-menu-wont-open', severity: 'S2', reproductions: 2, viewport: 'mobile' })]);
    expect(r.candidates[0]!.detail).toContain('"Products"');
  }, 120_000);

  it("an app's side bar is its menu: hidden on a phone, behind a button that does nothing", async () => {
    const r = await phone('/app-sidebar');
    expect(r.candidates).toEqual([expect.objectContaining({ ruleId: 'mobile-menu-wont-open', reproductions: 2 })]);
    expect(r.candidates[0]!.detail).toContain('"Customers"');
  }, 120_000);

  it('menu links hidden with no button to show them: for a person to check', async () => {
    const r = await phone('/menu-missing');
    expect(r.candidates).toEqual([expect.objectContaining({ ruleId: 'mobile-nav-missing', needsReview: true })]);
  }, 120_000);

  it('a menu on the screen under a layer (a tutorial) is shown, not hidden', async () => {
    const r = await phone('/menu-under-tutorial');
    expect([r.menu, r.candidates]).toEqual(['shown', []]);
  }, 120_000);

  it('a menu button a layer stops from being tapped is not tried, and says so; no claim on what it does', async () => {
    const r = await phone('/menu-button-under-tutorial');
    expect([r.menu, r.candidates]).toEqual([null, []]);
    expect(r.checkErrors).toEqual([expect.stringMatching(/^phone menu: not tried, as "Menu" could not be tapped: <div class="TourTipDisabledArea"/)]);
  }, 120_000);

  it('a menu that opens behind the page, and one that never closes', async () => {
    expect((await phone('/menu-behind')).candidates).toEqual([expect.objectContaining({ ruleId: 'mobile-menu-covered', reproductions: 2 })]);
    expect((await phone('/menu-stuck')).candidates).toEqual([expect.objectContaining({ ruleId: 'mobile-menu-wont-close', severity: 'S3', reproductions: 2 })]);
  }, 180_000);
});

describe('sliders on a phone', () => {
  it('a sliding row and a slider that follows the finger both move', async () => {
    for (const p of ['/slider-snap', '/slider-js']) {
      const r = await phone(p);
      expect([p, r.sliders.tested, r.candidates]).toEqual([p, 1, []]);
    }
  }, 120_000);

  it('a slider only its arrow moves, and one nothing moves', async () => {
    const arrows = await phone('/slider-arrows');
    expect(arrows.candidates).toEqual([expect.objectContaining({ ruleId: 'mobile-carousel-no-swipe', reproductions: 2, locator: 'div.carousel' })]);
    const stuck = await phone('/slider-stuck');
    expect(stuck.candidates).toEqual([expect.objectContaining({ ruleId: 'mobile-carousel-stuck', reproductions: 2 })]);
    expect(stuck.candidates[0]!.detail).toContain('1 of its 4 slides');
  }, 240_000);

  it('a slider that moves by itself is not judged', async () => {
    const auto = await phone('/slider-autoplay');
    expect([auto.sliders, auto.candidates]).toEqual([{ tested: 0, autoplay: 1 }, []]);
  }, 120_000);

  it('a slider under a layer (a tutorial) is not tried, and says so; no claim on what it does', async () => {
    const r = await phone('/slider-under-tutorial');
    expect([r.sliders, r.candidates]).toEqual([{ tested: 0, autoplay: 0 }, []]);
    expect(r.checkErrors).toEqual(['phone slider: not tried, as <div class="TourTipDisabledArea"> lies over div.carousel']);
  }, 120_000);
});

describe('the on-screen keyboard', () => {
  const look = async (path: string) => {
    const ctx = await session.newContext({ allowPrivate: true, viewport: PHONE, mobile: true });
    try {
      const page = await ctx.newPage();
      await page.goto(`${base}${path}`);
      const [form] = await findForms(page);
      const r = await keyboardHides(page, form!);
      expect(page.viewportSize()).toEqual({ width: PHONE.width, height: PHONE.height });
      return r;
    } finally {
      await ctx.close();
    }
  };

  it('fields that come into view above the keyboard are fine', async () => {
    expect(await look('/kb-ok')).toEqual({ checked: 3, problems: [] });
  }, 60_000);

  it('a bar fixed to the bottom of the screen covers the field being typed in', async () => {
    const r = await look('/kb-bar');
    expect(r.problems[0]).toEqual({ label: 'Name', what: 'field', how: 'covered', by: 'div.chat-bar' });
    const [c] = keyboardFindings('Form "Send" on /kb-bar', r.problems, 2);
    expect(c).toMatchObject({ ruleId: 'mobile-keyboard-hides-field', title: 'Form "Send" on /kb-bar: the phone keyboard hides "Name"', reproductions: 2 });
  }, 60_000);

  it('a cookie notice still waiting for its answer is not a bar over the form', async () => {
    expect((await look('/kb-cookies')).problems.filter((p) => p.what === 'field')).toEqual([]);
  }, 60_000);

  it('a locked sheet whose save button only fits without the keyboard', async () => {
    const r = await look('/kb-locked');
    expect(r.problems).toContainEqual({ label: 'Save', what: 'submit', how: 'out-of-view' });
    expect(keyboardFindings('Form "Save" on /kb-locked', r.problems, 1).map((c) => c.ruleId)).toContain('mobile-keyboard-hides-submit');
  }, 60_000);
});

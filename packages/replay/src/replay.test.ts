import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { BrowserSession } from '@proov/browser';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Flow, FlowStep } from './flow.js';
import { Recorder } from './recorder.js';
import { amountsInsteadOf, openStepSession, orderProblem, replayFlow, showsValue } from './replay.js';

let server: Server;
let base = '';
let renamed = false;
let removed = false;
const writes: string[] = [];
const session = new BrowserSession();
const page = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body style="font:16px sans-serif">${body}</body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html' }).end(page(s));
    const url = new URL(req.url ?? '/', 'http://x');
    if (req.method === 'POST') {
      writes.push(url.pathname);
      return res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
    }
    switch (url.pathname) {
      case '/':
        return html('<h1>Home</h1><a href="/shop">Shop</a> <a href="https://elsewhere.example/">Elsewhere</a>');
      case '/shop':
        return html(`<h1>Shop</h1><p>Mug — 10 JOD</p>${removed ? '' : `<button id="add">${renamed ? 'Add to basket' : 'Add to cart'}</button>`} <button>Delete account</button><p id="msg"></p>
          <form action="/results"><input name="q" placeholder="Search products"></form>
          <form action="/login" method="post"><label>Password <input type="password" name="pw"></label></form>
          <label>Size <select name="size"><option value="s">Small</option><option value="l">Large</option></select></label>
          <script>document.getElementById('add').onclick = async () => { try { const r = await fetch('/api/cart', { method: 'POST' }); document.getElementById('msg').textContent = r.ok ? 'Added to cart' : 'Could not add'; } catch { document.getElementById('msg').textContent = 'Could not add'; } };</script>`);
      case '/checkout':
        return html(`<h1>Checkout</h1><button data-testid="go">Place order</button> <button data-testid="bye">Delete account</button> <button>Create account</button>
          <form action="/signup" method="post"><label>Email <input name="email"></label><button>Sign up</button></form>
          <form action="/find"><label>Find <input name="q"></label></form>
          <button id="lone">Buy now</button> <label for="paybtn">Continue</label><button id="paybtn" hidden>Place order</button>
          <button><img alt="Checkout and pay" src="data:,"></button> <button role="link">Order now</button>
          <form id="ship" action="/ship"><label>Note <input name="note"></label><label>Speed <select name="speed"><option>Normal</option><option>Fast</option></select></label><button type="button">Place order</button></form>
          <form id="far" action="/far"><label>Gift <input name="gift"></label></form><button form="far">Pay now</button>`);
      case '/lone':
        return html(`<h1>Lone</h1><button autofocus>Buy now</button> <a onclick="fetch('/api/buy', { method: 'POST' })">Complete purchase</a>
          <form action="/order/place" method="post"><label>Name <input name="n"></label><button>Continue</button></form>
          <proov-box></proov-box>
          <script>customElements.define('proov-box', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<form action="/join"><label>Inner email <input name="e"></label><button>Sign up</button></form>'; } });</script>`);
      case '/edit':
        return html(`<h1>Edit</h1><form action="/save" method="post"><label>Title <input name="t"></label><button>Save</button><button formaction="/remove">Delete</button></form>`);
      case '/rows':
        return html(`<h1>Rows</h1><ul id="rows"><li>Apple</li><li>Banana</li></ul>
          <label><input id="more" type="checkbox"> Show more</label> <label><input id="dead" type="checkbox"> Does nothing</label>
          <script>document.getElementById('more').onchange = () => { document.getElementById('rows').insertAdjacentHTML('beforeend', '<li>Cherry</li>'); };</script>`);
      case '/tools':
        return html(`<h1>Tools</h1><form id="signoff" action="/tools/remove-background"><label>Image <input name="i"></label><label>Mode <select name="m"><option>A</option><option>B</option></select></label><button>Go</button></form>
          <a href="/plans" title="Cancel anytime">Plans</a> <div role="tab" tabindex="0">Report <button aria-label="Remove"></button></div>
          <form action="/save"><button>Log out</button><label>Bio <input name="b"></label><label>Size <select name="s"><option>S</option><option>L</option></select></label></form>
          <form action="/cart"><button>Remove</button><button>Update cart</button><label>Quantity <input name="q"></label></form>`);
      case '/rich':
        return html(`<h1>Rich</h1><button title="Register now">Continue</button> <label for="b2">Create account</label><button id="b2">Next</button> <button formaction="/place-order">Go on</button>
          <form id="register-form" action="/enter"><label>Your name <input name="n"></label></form>
          <form action="/gift"><label>Message <input name="m"></label><button type="button">Add note</button><button type="button">Pay by card</button></form>
          <form action="/coupon"><label>Coupon <input name="c"></label><input type="image" alt="Pay now" src="data:,"></form>`);
      case '/pick':
        return html(`<h1>Pick</h1><button aria-label="Open settings">Delete workspace</button>
          <label>Action <select name="a"><option value="keep">Keep</option><option value="del">Delete account</option></select></label>
          <form action="/branch" method="post"><label>Branch <select name="b"><option value="n">North</option><option value="s" selected>South</option></select></label><button>Continue</button></form>
          <div><strong>Acme</strong><br><button>Open</button></div>
          <form><input type="radio" name="ws" id="wa" checked><label for="wa">Acme</label><input type="radio" name="ws" id="wb"><label for="wb">Beta</label></form>`);
      case '/results':
        return html(`<h1>Results</h1><p>${url.searchParams.get('q') === 'mug' ? '1 result' : 'No results'}</p>`);
      default:
        return res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => server.close(() => r()));
});

/** Where a person would click the element: its middle, in viewport coordinates. */
const at = async (p: Page, selector: string) => {
  const b = (await p.locator(selector).first().boundingBox())!;
  return [b.x + b.width / 2, b.y + b.height / 2] as const;
};
// The recorder's page is private; the test reaches it the way the dashboard would see it: by point.
const pageOf = (r: Recorder) => (r as unknown as { page: Page }).page;

let recorded: Flow;

describe('recording a flow', () => {
  it('writes down clicks, typing, keys and checks with a locator chain — not the clicks into fields', async () => {
    const r = await Recorder.start(session, `${base}/`, { allowPrivate: true });
    try {
      const p = pageOf(r);
      expect((await r.click(...(await at(p, 'text=Shop')))).step).toMatchObject({ kind: 'click', target: { role: 'link', name: 'Shop' } });
      expect(p.url()).toBe(`${base}/shop`);
      expect((await r.click(...(await at(p, '#add')))).step).toMatchObject({ kind: 'click', target: { role: 'button', name: 'Add to cart', css: '#add' } });
      expect((await r.expectText('Added to cart')).step).toEqual({ kind: 'expect-text', text: 'Added to cart' });
      expect(await r.expectText('Free shipping')).toMatchObject({ message: expect.stringContaining('not shown') });
      expect(await r.click(...(await at(p, 'input[name=q]')))).toEqual({});
      await r.type('mu');
      expect((await r.type('g')).step).toMatchObject({ kind: 'fill', value: 'mug', target: { role: 'textbox', placeholder: 'Search products' } });
      await r.press('Enter');
      expect(p.url()).toContain('/results?q=mug');
      await r.expectText('1 result');
      expect(r.summary).toEqual([
        'Click link "Shop"',
        'Click button "Add to cart"',
        'Check "Added to cart" is shown',
        'Type "mug" into field "Search products"',
        'Press Enter',
        'Check "1 result" is shown',
      ]);
      recorded = { name: 'Buy a mug', startUrl: `${base}/`, steps: [...r.steps] };
    } finally {
      await r.close();
    }
  }, 60_000);

  it('never records a password, offers a dropdown’s options, and stays on the site', async () => {
    const r = await Recorder.start(session, `${base}/shop`, { allowPrivate: true });
    try {
      const p = pageOf(r);
      await r.click(...(await at(p, 'input[name=pw]')));
      expect(await r.type('secret-123')).toMatchObject({ message: expect.stringContaining('Passwords are not recorded') });
      expect(r.steps).toEqual([]);
      const pick = await r.click(...(await at(p, 'select')));
      expect(pick.options).toEqual([
        { value: 's', label: 'Small' },
        { value: 'l', label: 'Large' },
      ]);
      expect((await r.choose('l')).step).toMatchObject({ kind: 'select', value: 'l', target: { label: 'Size' } });
      expect(await r.goto('https://elsewhere.example/')).toMatchObject({ message: 'A flow stays on the site.' });
    } finally {
      await r.close();
    }
  }, 60_000);
});

describe('replaying a flow', () => {
  const run = async (allowWrites: boolean) => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      return await replayFlow(ctx, recorded, { allowWrites, stepTimeoutMs: 3000 });
    } finally {
      await ctx.close();
    }
  };

  it('passes when the site still works, with each step timed', async () => {
    writes.length = 0;
    const r = await run(true);
    expect(r).toMatchObject({ outcome: 'passed', blockedWrites: 0 });
    expect(r.steps.every((s) => s.ok)).toBe(true);
    expect(r.finalUrl).toContain('/results?q=mug');
    expect(writes).toEqual(['/api/cart']);
    expect(r.shot?.length).toBeGreaterThan(1000);
  }, 60_000);

  it('without permission nothing is written; a step that needed the write is "stopped", not failed', async () => {
    writes.length = 0;
    const r = await run(false);
    expect(writes).toEqual([]);
    expect(r).toMatchObject({ outcome: 'stopped', at: 2, blockedWrites: 1 });
    expect(r.message).toContain('sending was off');
  }, 60_000);

  it('a renamed button is still found (the next way in its chain) — the flow still works', async () => {
    renamed = true;
    try {
      expect((await run(true)).outcome).toBe('passed');
    } finally {
      renamed = false;
    }
  }, 60_000);

  it('fails at the step whose element is gone, saying which', async () => {
    removed = true;
    try {
      const r = await run(true);
      expect(r).toMatchObject({ outcome: 'failed', at: 1 });
      expect(r.message).toBe('Could not find button "Add to cart" on the page.');
      expect(r.outline).toMatch(/^Page title: t\n/);
    } finally {
      removed = false;
    }
  }, 60_000);

  it('never presses delete, cancel or log out in a replay', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const flow: Flow = { name: 'x', startUrl: `${base}/shop`, steps: [{ kind: 'click', target: { role: 'button', name: 'Delete account', css: 'button:nth-of-type(2)' } }] };
      const r = await replayFlow(ctx, flow, { allowWrites: true });
      expect(r).toMatchObject({ outcome: 'stopped', at: 0 });
      expect(r.message).toContain('never pressed');
    } finally {
      await ctx.close();
    }
  }, 60_000);
});

describe('the control pressed, judged on the page itself', () => {
  const refuse = (p: { role: string; name: string }) => (p.role !== 'link' && /place order|sign up|create account/i.test(p.name) ? `"${p.name}" is refused` : null);

  it('a step that names only a test id, or calls a button a link, is judged by the element it presses', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const s = await openStepSession(ctx, `${base}/checkout`, { allowWrites: true, stepTimeoutMs: 2000, refuse });
      if ('problem' in s) throw new Error(s.problem);
      expect(await s.run({ kind: 'click', target: { css: '', testId: 'go' } })).toEqual({ ok: false, problem: '"Place order" is refused', stopped: false });
      expect(await s.run({ kind: 'click', target: { css: '', role: 'link', name: 'Create account', text: 'Create account' } })).toEqual({ ok: false, problem: '"Create account" is refused', stopped: false });
      // Deleting is never pressed, with or without the caller's own rule.
      expect(await s.run({ kind: 'click', target: { css: '', testId: 'bye' } })).toMatchObject({ ok: false, problem: expect.stringContaining('deletes, cancels or logs out'), stopped: false });
      await s.close();
      const writesBefore = writes.length;
      const r = await replayFlow(ctx, { name: 'x', startUrl: `${base}/checkout`, steps: [{ kind: 'click', target: { css: '', testId: 'go' } }] }, { allowWrites: true, refuse });
      expect(r).toMatchObject({ outcome: 'stopped', at: 0, message: '"Place order" is refused' });
      expect(writes.slice(writesBefore)).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('what is really pressed is judged: a label for a hidden button, an image button, a button that says it is a link', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const s = await openStepSession(ctx, `${base}/checkout`, { allowWrites: true, stepTimeoutMs: 2000, refuse: (p) => (p.role !== 'link' && /place order|buy now|order now|checkout and pay/i.test(p.name) ? `"${p.name}" is refused` : null) });
      if ('problem' in s) throw new Error(s.problem);
      // The label stands for its control: the hidden "Place order" button is what the click presses.
      expect(await s.run({ kind: 'click', target: { css: '', text: 'Continue' } })).toEqual({ ok: false, problem: '"Place order" is refused', stopped: false });
      expect(await s.run({ kind: 'click', target: { css: '', role: 'button', name: 'Checkout and pay' } })).toEqual({ ok: false, problem: '"Checkout and pay" is refused', stopped: false });
      expect(await s.run({ kind: 'click', target: { css: '', text: 'Order now' } })).toEqual({ ok: false, problem: '"Order now" is refused', stopped: false });
      await s.close();
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('Enter on a lone button, in a form whose only button is type=button, or tied to a button outside it; and a choice in a form', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const s = await openStepSession(ctx, `${base}/checkout`, { allowWrites: true, stepTimeoutMs: 2000, refuse: (p) => (p.role !== 'link' && /place order|buy now|pay now/i.test(p.name) ? `"${p.name}" is refused` : null) });
      if ('problem' in s) throw new Error(s.problem);
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Note' }, value: 'x' })).toEqual({ ok: false, problem: 'Typing here could send a form: "Place order" is refused', stopped: false });
      expect(await s.run({ kind: 'select', target: { css: '', role: 'combobox', name: 'Speed' }, value: 'Fast' })).toEqual({ ok: false, problem: 'Choosing here could send a form: "Place order" is refused', stopped: false });
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Gift' }, value: 'y' })).toEqual({ ok: false, problem: 'Typing here could send a form: "Pay now" is refused', stopped: false });
      await s.close();
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('Enter on a focused lone button, a link without an address, a submit judged by its form, and a form in a shadow root', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const refuse = (p: { role: string; name: string }) => (p.role !== 'link' && /buy now|complete purchase|sign up|\/order\/place/i.test(p.name) ? `"${p.name}" is refused` : null);
      const s = await openStepSession(ctx, `${base}/lone`, { allowWrites: true, stepTimeoutMs: 2000, refuse });
      if ('problem' in s) throw new Error(s.problem);
      const writesBefore = writes.length;
      expect(await s.run({ kind: 'press', key: 'Enter' })).toEqual({ ok: false, problem: 'Enter would press or send it: "Buy now" is refused', stopped: false });
      expect(await s.run({ kind: 'click', target: { css: '', text: 'Complete purchase' } })).toEqual({ ok: false, problem: '"Complete purchase" is refused', stopped: false });
      expect(await s.run({ kind: 'click', target: { css: '', role: 'button', name: 'Continue' } })).toEqual({ ok: false, problem: '"/order/place" is refused', stopped: false });
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Inner email' }, value: 'qa@example.test' })).toEqual({ ok: false, problem: 'Typing here could send a form: "Sign up" is refused', stopped: false });
      expect(writes.slice(writesBefore)).toEqual([]);
      await s.close();
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('a caller sees everything that describes a control, from the page: tooltip, label, a button\'s address, the form, its other buttons', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const seen: { role: string; name: string; more?: string; also?: true }[] = [];
      const refuse = (p: { role: string; name: string; more?: string; also?: true }) => (seen.push(p), /register|create account|place-order|pay /i.test(`${p.name} ${p.more ?? ''}`) ? `"${p.name}" is refused` : null);
      const s = await openStepSession(ctx, `${base}/rich`, { allowWrites: true, stepTimeoutMs: 2000, refuse });
      if ('problem' in s) throw new Error(s.problem);
      expect(await s.run({ kind: 'click', target: { css: '', role: 'button', name: 'Continue' } })).toEqual({ ok: false, problem: '"Continue" is refused', stopped: false });
      expect(seen.at(-1)).toEqual({ role: 'button', name: 'Continue', more: 'Register now' });
      expect(await s.run({ kind: 'click', target: { css: '', text: 'Next' } })).toEqual({ ok: false, problem: '"Next" is refused', stopped: false });
      expect(seen.at(-1)).toEqual({ role: 'button', name: 'Next', more: 'Create account' });
      expect(await s.run({ kind: 'click', target: { css: '', text: 'Go on' } })).toEqual({ ok: false, problem: '"Go on" is refused', stopped: false });
      expect(seen.at(-1)).toEqual({ role: 'button', name: 'Go on', more: '/place-order' });
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Your name' }, value: 'x' })).toEqual({ ok: false, problem: 'Typing here could send a form: "register-form /enter" is refused', stopped: false });
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Message' }, value: 'x' })).toEqual({ ok: false, problem: 'Typing here could send a form: "Pay by card" is refused', stopped: false });
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Coupon' }, value: 'x' })).toEqual({ ok: false, problem: 'Typing here could send a form: "Pay now" is refused', stopped: false });
      await s.close();
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('with no rule of the caller, a control that deletes is refused even when the step named only its test id', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const s = await openStepSession(ctx, `${base}/checkout`, { allowWrites: true, stepTimeoutMs: 2000 });
      if ('problem' in s) throw new Error(s.problem);
      expect(await s.run({ kind: 'click', target: { css: '', testId: 'bye' } })).toEqual({ ok: false, problem: '"Delete account" deletes, cancels or logs out — never pressed.', stopped: false });
      await s.close();
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('ordinary actions on a site are not refused: a form address or a tooltip that says "remove" or "cancel" is not a delete', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const s = await openStepSession(ctx, `${base}/tools`, { allowWrites: false, stepTimeoutMs: 2000 });
      if ('problem' in s) throw new Error(s.problem);
      const back = () => s.run({ kind: 'goto', url: `${base}/tools` });
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Image' }, value: 'cat.png' })).toEqual({ ok: true });
      expect(await s.run({ kind: 'select', target: { css: '', role: 'combobox', name: 'Mode' }, value: 'B' })).toEqual({ ok: true });
      expect(await s.run({ kind: 'click', target: { css: '', role: 'button', name: 'Go' } })).toEqual({ ok: true });
      await back();
      expect(await s.run({ kind: 'click', target: { css: '', role: 'link', name: 'Plans' } })).toEqual({ ok: true });
      await back();
      expect(await s.run({ kind: 'click', target: { css: '', text: 'Report' } })).toEqual({ ok: true });
      // A page-wide form whose first submit is "Log out": typing and choosing are fine; Enter would really press it.
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Bio' }, value: 'hello' })).toEqual({ ok: true });
      expect(await s.run({ kind: 'select', target: { css: '', role: 'combobox', name: 'Size' }, value: 'L' })).toEqual({ ok: true });
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Bio' }, value: 'hello again' })).toEqual({ ok: true });
      expect(await s.run({ kind: 'press', key: 'Enter' })).toMatchObject({ ok: false, problem: expect.stringContaining('"Log out" deletes, cancels or logs out'), stopped: false });
      // "Remove" first, "Update cart" second: typing a quantity is fine; Enter would press Remove.
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Quantity' }, value: '2' })).toEqual({ ok: true });
      expect(await s.run({ kind: 'press', key: 'Enter' })).toMatchObject({ ok: false, problem: expect.stringContaining('"Remove" deletes, cancels or logs out'), stopped: false });
      await s.close();
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('an edit form with Save and Delete: typing and Enter go on (Enter presses Save); Delete itself is never pressed', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const s = await openStepSession(ctx, `${base}/edit`, { allowWrites: false, stepTimeoutMs: 2000 });
      if ('problem' in s) throw new Error(s.problem);
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Title' }, value: 'New title' })).toEqual({ ok: true });
      expect(await s.run({ kind: 'press', key: 'Enter' })).toEqual({ ok: true });
      await s.close();
      const r = await openStepSession(ctx, `${base}/edit`, { allowWrites: false, stepTimeoutMs: 2000 });
      if ('problem' in r) throw new Error(r.problem);
      expect(await r.run({ kind: 'click', target: { css: '', role: 'button', name: 'Delete' } })).toMatchObject({ ok: false, problem: expect.stringContaining('deletes, cancels or logs out'), stopped: false });
      await r.close();
    } finally {
      await ctx.close();
    }
  }, 60_000);

  it('Enter in a form is judged by what it would submit: a sign-up form is refused, a search is not', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const s = await openStepSession(ctx, `${base}/checkout`, { allowWrites: true, stepTimeoutMs: 2000, refuse });
      if ('problem' in s) throw new Error(s.problem);
      const writesBefore = writes.length;
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Email' }, value: 'qa@example.test' })).toEqual({ ok: false, problem: 'Typing here could send a form: "Sign up" is refused', stopped: false });
      expect(writes.slice(writesBefore)).toEqual([]);
      expect(await s.run({ kind: 'fill', target: { css: '', label: 'Find' }, value: 'mug' })).toEqual({ ok: true });
      expect(await s.run({ kind: 'press', key: 'Enter' })).toEqual({ ok: true });
      await s.close();
    } finally {
      await ctx.close();
    }
  }, 60_000);
});

describe('proofs of an order, and that an action did something', () => {
  it('says which text is missing, or out of order', () => {
    expect(orderProblem(['apple', 'BANANA'], 'Apple\nBanana\nCherry')).toBeNull();
    expect(orderProblem(['Banana', 'Apple'], 'Apple\nBanana')).toBe('"Apple" is not shown after "Banana" on the page.');
    expect(orderProblem(['Apple', 'Kiwi'], 'Apple\nBanana')).toBe('"Kiwi" is not shown on the page.');
  });

  const run = async (steps: FlowStep[]) => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      return await replayFlow(ctx, { name: 'Rows', startUrl: `${base}/rows`, steps }, { allowWrites: false, stepTimeoutMs: 1500 });
    } finally {
      await ctx.close();
    }
  };
  const tick = (name: string): FlowStep => ({ kind: 'click', target: { css: '', role: 'checkbox', name } });

  it('an order on a real page', async () => {
    expect(await run([{ kind: 'expect-order', texts: ['Apple', 'Banana'] }])).toMatchObject({ outcome: 'passed' });
    expect(await run([{ kind: 'expect-order', texts: ['Banana', 'Apple'] }])).toMatchObject({ outcome: 'failed', at: 0, message: '"Apple" is not shown after "Banana" on the page.' });
  }, 60_000);

  it('a control that changes the page passes; one that changes nothing fails, whatever its own tick did', async () => {
    expect(await run([tick('Show more'), { kind: 'expect-change' }])).toMatchObject({ outcome: 'passed' });
    expect(await run([tick('Does nothing'), { kind: 'expect-change' }])).toMatchObject({ outcome: 'failed', at: 1, message: 'Nothing on the page changed after the last step.' });
  }, 60_000);

  it('with no action before it there is nothing to compare', async () => {
    expect(await run([{ kind: 'expect-change' }])).toMatchObject({ outcome: 'failed', message: 'No action on this page came before this check.' });
  }, 60_000);
});

describe('a step session (one step at a time, for a tester that looks before each step)', () => {
  it('follows a link, shows the page outline, stops writes, never presses delete, and says what it could not find', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const s = await openStepSession(ctx, `${base}/`, { allowWrites: false, stepTimeoutMs: 2000 });
      if ('problem' in s) throw new Error(s.problem);
      expect(await s.outline()).toContain('link "Shop"');
      expect(await s.run({ kind: 'click', target: { css: '', role: 'link', name: 'Shop' } })).toEqual({ ok: true });
      expect(s.url()).toBe(`${base}/shop`);
      expect(await s.outline()).toContain('button "Add to cart"');
      expect(await s.run({ kind: 'click', target: { css: '', role: 'button', name: 'Checkout' } })).toEqual({ ok: false, problem: 'Could not find button "Checkout" on the page.', stopped: false });
      // The add sends a write; sending is off, so the result it waits for never comes: stopped, not failed.
      const writesBefore = writes.length;
      expect(await s.run({ kind: 'click', target: { css: '', role: 'button', name: 'Add to cart' } })).toEqual({ ok: true });
      expect(await s.run({ kind: 'expect-text', text: 'Added to cart' })).toEqual({ ok: false, problem: '"Added to cart" is not shown on the page.', stopped: true });
      expect(writes.slice(writesBefore)).toEqual([]);
      // Told to the tester, who can try another way: a delete is never pressed, it is not "sending was off".
      const del = await s.run({ kind: 'click', target: { css: '', role: 'button', name: 'Delete account' } });
      expect(del).toEqual({ ok: false, problem: '"Delete account" deletes, cancels or logs out — never pressed in a replay.', stopped: false });
      await s.close();
      expect(await openStepSession(ctx, 'http://127.0.0.1:1/', { allowWrites: false })).toMatchObject({ problem: expect.stringMatching(/The start page did not open/) });
    } finally {
      await ctx.close();
    }
  }, 60_000);
});

describe('what a step pressed, in the page’s own words', () => {
  it('judges the words a control shows and the option a choice picks, and says what each step pressed', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const s = await openStepSession(ctx, `${base}/pick`, { allowWrites: false, stepTimeoutMs: 2000, readPicks: true });
      if ('problem' in s) throw new Error(s.problem);
      // Named "Open settings" for a screen reader, it shows "Delete workspace": a person reads that.
      expect(await s.run({ kind: 'click', target: { css: '', role: 'button', name: 'Open settings' } })).toMatchObject({ ok: false, problem: '"Delete workspace" deletes, cancels or logs out — never pressed.' });
      expect(await s.run({ kind: 'select', target: { css: '', role: 'combobox', name: 'Action' }, value: 'del' })).toMatchObject({ ok: false, problem: '"Delete account" deletes, cancels or logs out — never pressed.' });
      expect(await s.run({ kind: 'select', target: { css: '', role: 'combobox', name: 'Branch' }, value: 'n' })).toEqual({ ok: true });
      expect(s.lastStep()).toEqual({ pressed: ['North'], visible: ['North'], around: '', stopped: false, missing: false });
      expect(await s.lines()).toEqual(expect.arrayContaining(['Pick', 'North', 'South', 'Acme', 'Open']));
      // The form's button sends what the form chose; sending is off, so it is stopped and said to be.
      const writesBefore = writes.length;
      expect(await s.run({ kind: 'click', target: { css: '', role: 'button', name: 'Continue' } })).toEqual({ ok: true });
      expect(s.lastStep()).toMatchObject({ pressed: ['Continue', 'North'], stopped: true });
      expect(writes.slice(writesBefore)).toEqual([]);
      await s.run({ kind: 'goto', url: `${base}/pick` });
      expect(await s.run({ kind: 'click', target: { css: '', role: 'button', name: 'Open' } })).toEqual({ ok: true });
      expect(s.lastStep()).toEqual({ pressed: ['Open'], visible: ['Open'], around: 'Acme', stopped: false, missing: false });
      expect(await s.run({ kind: 'click', target: { css: '', role: 'button', name: 'Gone' } })).toMatchObject({ ok: false });
      expect(s.lastStep().missing).toBe(true);
      // A round button is read by its own label, not by what the form had picked before the click.
      expect(await s.run({ kind: 'click', target: { css: '', role: 'radio', name: 'Beta' } })).toEqual({ ok: true });
      expect(s.lastStep().pressed).toEqual(['Beta']);
      await s.close();
      // A session that does not ask what a step picked keeps only the element's own words.
      const plain = await openStepSession(ctx, `${base}/pick`, { allowWrites: false, stepTimeoutMs: 2000 });
      if ('problem' in plain) throw new Error(plain.problem);
      expect(await plain.run({ kind: 'click', target: { css: '', role: 'button', name: 'Open' } })).toEqual({ ok: true });
      expect(plain.lastStep()).toEqual({ pressed: ['Open'], visible: [], around: '', stopped: false, missing: false });
      await plain.close();
    } finally {
      await ctx.close();
    }
  }, 60_000);
});

describe('what a failed proof can say', () => {
  it('names the amounts a page shows in the same currency', () => {
    expect(amountsInsteadOf('96.00 SAR', 'Lantern 120.00 SAR, Tent 300 SAR, shipping 5 USD')).toEqual(['120.00 SAR', '300 SAR']);
    expect(amountsInsteadOf('$12.50', 'Now $15.00 or $9')).toEqual(['$15.00', '$9']);
    expect(amountsInsteadOf('230.00 ر.س', 'الكشف 200.00 ر.س')).toEqual(['200.00 ر.س']);
    expect(amountsInsteadOf('Signed in as Yusuf', 'Signed in as Dana 5 SAR')).toEqual([]);
    expect(amountsInsteadOf('SAR', 'Lantern 120 SAR')).toEqual([]);
  });
});

describe('showsValue', () => {
  it('finds a number however the page wrote it', () => {
    expect(showsValue(['Phone: 050 000-0012'], '+966500000012')).toBe(true);
    expect(showsValue(['٠٥٠٠٠٠٠٠١٢'], '0500000012')).toBe(true);
    expect(showsValue(['Phone:'], '0500000012')).toBe(false);
    expect(showsValue(['Order 500000099'], '0500000012')).toBe(false);
    // Digits from two numbers on one page are no number.
    expect(showsValue(['Order 5000\nItem 00012'], '0500000012')).toBe(false);
  });

  it('finds other text as a person reads it, in a field too', () => {
    expect(showsValue(['Email  QA@Example.test  here'], 'qa@example.test')).toBe(true);
    expect(showsValue(['nothing', 'Sara Haddad'], 'sara haddad')).toBe(true);
    expect(showsValue(['Sara'], 'Sara Haddad')).toBe(false);
  });
});

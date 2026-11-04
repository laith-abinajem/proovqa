import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { BrowserSession } from '@proov/browser';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Flow } from './flow.js';
import { Recorder } from './recorder.js';
import { openStepSession, replayFlow } from './replay.js';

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
      const del = await s.run({ kind: 'click', target: { css: '', role: 'button', name: 'Delete account' } });
      expect(del).toMatchObject({ ok: false, stopped: true });
      await s.close();
      expect(await openStepSession(ctx, 'http://127.0.0.1:1/', { allowWrites: false })).toMatchObject({ problem: expect.stringMatching(/The start page did not open/) });
    } finally {
      await ctx.close();
    }
  }, 60_000);
});

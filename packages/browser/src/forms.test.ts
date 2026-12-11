import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findForms, phoneTail, runFormCase, signatureOf, type FoundForm } from './forms.js';
import { watchErrors } from './script-errors.js';
import { BrowserSession } from './session.js';

const posts: { path: string; body: string }[] = [];
/** GET requests that carried an entry (a JSONP subscribe call). */
const gets: string[] = [];
/** A form service on another host (localhost vs 127.0.0.1), like Formspree or HubSpot. */
const servicePosts: string[] = [];
let server: Server;
let service: Server;
let base = '';
let serviceBase = '';
const session = new BrowserSession();

const page = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body>${body}</body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (s: string, status = 200) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(page(s));
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        posts.push({ path: req.url ?? '', body });
        if (req.url === '/api/items') return res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"boom"}');
        return html('<h1 role="status">Thanks, we got your message</h1>');
      });
      return;
    }
    if (req.url?.startsWith('/subscribe?')) {
      // Classic newsletter embed: the email goes out in a script address (JSONP), not a POST.
      gets.push(req.url);
      return res.writeHead(200, { 'content-type': 'text/javascript' }).end('subscribed({ "result": "success" })');
    }
    // A theme script broken on every page, the search results too.
    if (req.url?.startsWith('/theme-search')) return html(`<script>throw new Error('theme broke')</script><form action="/theme-search"><label>Search <input name="s"></label><button>Search</button></form>`);
    switch (req.url) {
      case '/add-row':
        // "Add tag" adds one more tag field; the form is saved elsewhere.
        return html(`<form onsubmit="event.preventDefault(); const l = document.createElement('label'); l.innerHTML = 'Tag ' + (this.querySelectorAll('input').length + 1) + ' <input name=t>'; this.querySelector('button').before(l)"><label>Tag 1 <input name="t1"></label><button>Add tag</button></form>`);
      case '/add-box':
        // The same, as an app draws it: the new box has no text of its own, only its name.
        return html(`<form onsubmit="event.preventDefault(); const i = document.createElement('input'); i.setAttribute('aria-label', 'Customer tag ' + (this.querySelectorAll('input').length + 1)); this.querySelector('button').before(i)"><input aria-label="Customer tag 1"><button>Add customer tag</button></form>`);
      case '/dead-button':
        return html(`<form onsubmit="event.preventDefault()"><label>Tag 1 <input name="t1"></label><button>Add tag</button></form>`);
      case '/handler-error':
        return html(`<form onsubmit="event.preventDefault(); notDefinedOnThisPage.go()"><label>Search <input name="q"></label><button>Go</button></form>`);
      case '/widget-on-send':
        return html(`<form onsubmit="event.preventDefault(); const s = document.createElement('script'); s.src = '${serviceBase}/widget.js'; document.body.append(s)"><label>Search <input name="q"></label><button>Go</button></form>`);
      case '/jsonp':
        return html(`<form id="nl"><label>Email <input type="email" name="email" required></label><button>Subscribe</button></form><p id="out" role="status"></p>
          <script>window.subscribed = () => (document.getElementById('out').textContent = 'You are on the list');
          document.getElementById('nl').onsubmit = (e) => { e.preventDefault(); const s = document.createElement('script'); s.src = '/subscribe?email=' + encodeURIComponent(e.target.email.value) + '&c=subscribed'; document.head.appendChild(s); };</script>`);
      case '/autosave':
        // Saves a draft on every key, before anything is submitted.
        return html(`<form method="post" action="/contact"><label>Note <textarea name="note" required></textarea></label><button>Send</button></form>
          <script>document.querySelector('textarea').addEventListener('input', (e) => fetch('/api/draft', { method: 'POST', body: e.target.value }));</script>`);
      case '/contact':
        return html(`<form method="post" action="/contact">
          <label for="n">Name *</label><input id="n" name="name" required>
          <label>Email <input type="email" name="email" required></label>
          <label>Phone <input type="tel" name="phone" pattern="[0-9+ ]{7,15}"></label>
          <label>Age <input type="number" name="age" min="18" max="99"></label>
          <label>Topic <select name="topic" required><option value="">Choose</option><option value="sales">Sales</option></select></label>
          <label>Message <textarea name="message" required maxlength="500"></textarea></label>
          <label><input type="checkbox" name="terms" required> I agree</label>
          <button>Send</button></form>`);
      case '/js-form':
        // Validated by its own script: no browser validation, an error drawn next to the field.
        return html(`<form method="post" action="/contact" novalidate id="f"><div><label for="e">Email</label><input id="e" name="email"><span class="error" id="err"></span></div><button>Join</button></form>
          <script>document.getElementById('f').onsubmit = (ev) => { const v = document.getElementById('e').value; if (!/@/.test(v)) { ev.preventDefault(); document.getElementById('err').textContent = 'Enter a valid email'; } };</script>`);
      case '/app':
        // An app screen: fields and a Save button, no <form>; Save calls an API that fails.
        return html(`<div class="panel"><label>Customer name <input name="customer" required></label><label>Notes <textarea name="notes"></textarea></label>
          <button id="save">Save</button></div><script>document.getElementById('save').onclick = () => fetch('/api/items', { method: 'POST', body: JSON.stringify({ name: document.querySelector('[name=customer]').value }) });</script>`);
      case '/service':
        // Posts to a form service on another host; the page sends an analytics beacon when a
        // field is invalid (never the form's own request).
        return html(`<form method="post" action="${serviceBase}/f/abc"><label>Email <input type="email" name="email" required></label><button>Subscribe</button></form>
          <script>document.addEventListener('invalid', () => navigator.sendBeacon('/collect', 'invalid'), true);</script>`);
      case '/upload':
        // Asks for an image and checks it in a script before sending.
        return html(`<form method="post" action="/contact" enctype="multipart/form-data" id="u"><label>Photo <input type="file" name="photo" accept="image/*" required></label><span class="error" id="perr"></span><button>Upload</button></form>
          <script>document.getElementById('u').onsubmit = (e) => { const f = e.target.photo.files[0]; if (f && !f.type.startsWith('image/')) { e.preventDefault(); document.getElementById('perr').textContent = 'Please choose an image'; } };</script>`);
      case '/confirm-form':
        return html('<form id="c" method="post" action="/contact"><label>Name <input name="name"></label><button>Send</button></form><script>document.getElementById("c").onsubmit = () => confirm("Press OK to proceed!");</script>');
      case '/cart-get':
        return html('<form id="k" onsubmit="return false"><label>Quantity <input type="number" name="quantity" value="1" min="1"></label><button type="button" onclick="fetch(\'/add_to_cart/1?quantity=\' + document.querySelector(\'[name=quantity]\').value)">Add to cart</button></form>');
      case '/dead-form':
        return html('<form id="d"><label>Name <input name="name"></label><button>Send</button></form><script>document.getElementById("d").onsubmit = (e) => e.preventDefault();</script>');
      case '/other':
        return html(`<form role="search" action="/search"><input type="search" name="q"><button>Search</button></form>
          <form method="post" action="/login"><input type="email" name="email"><input type="password" name="password"><button>Log in</button></form>
          <form method="post" action="/account/password"><label>New password <input type="password" name="pw"></label><button>Save</button></form>
          <form><label>Sort by <select name="sort"><option value="name">Name</option><option value="price">Price</option></select></label></form>
          <form action="/account"><input type="email" name="side_email"><input type="password" name="side_password"></form>
          <form action="/find"><input name="q"></form>
          <form><label>Name <input name="customer"></label><label>City <input name="city"></label><button type="button">Save</button></form>`);
      default:
        return html('<h1>Search results</h1>');
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  service = createServer((req, res) => {
    servicePosts.push(`${req.method} ${req.url}`);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page('<h1 role="status">You are subscribed</h1>'));
  });
  // No host: listens on both IPv4 and IPv6, whichever "localhost" resolves to.
  await new Promise<void>((r) => service.listen(0, r));
  serviceBase = `http://localhost:${(service.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => server.close(() => r()));
  await new Promise<void>((r) => service.close(() => r()));
});

const open = async (path: string) => {
  const ctx = await session.newContext({ allowPrivate: true });
  const p = await ctx.newPage();
  // As the scan opens a form's page: what it throws on opening is known.
  await watchErrors(p);
  await p.goto(base + path);
  return { ctx, p, forms: await findForms(p) };
};
const byName = (f: FoundForm, name: string) => f.fields.find((x) => x.name === name)!.key;

describe('phoneTail', () => {
  it('finds one number however it is written, and refuses one too short to tell from other text', () => {
    for (const written of ['0500000012', '+966500000012', '050 000-0012']) expect(phoneTail(written), written).toBe('500000012');
    expect(phoneTail('0000012')).toBeNull();
    expect(phoneTail('')).toBeNull();
  });
});

describe('findForms', () => {
  it('reads every field: type, required (attribute or *), limits, options', async () => {
    const { ctx, forms } = await open('/contact');
    expect(forms).toHaveLength(1);
    const f = forms[0]!;
    expect(f).toMatchObject({ kind: 'data', method: 'post', formless: false, submitLabel: 'Send' });
    const fields = Object.fromEntries(f.fields.map((x) => [x.name, x]));
    expect(fields['name']).toMatchObject({ type: 'text', required: true, label: 'Name *' });
    expect(fields['email']).toMatchObject({ type: 'email', required: true });
    expect(fields['phone']).toMatchObject({ type: 'tel', required: false, pattern: '[0-9+ ]{7,15}' });
    expect(fields['age']).toMatchObject({ type: 'number', min: 18, max: 99 });
    expect(fields['topic']).toMatchObject({ type: 'select', required: true, options: ['sales'] });
    expect(fields['message']).toMatchObject({ type: 'textarea', required: true, maxLength: 500 });
    expect(fields['terms']).toMatchObject({ type: 'checkbox', required: true });
    await ctx.close();
  }, 60_000);

  it('finds app screens without a <form>, tells search, login and change-password forms apart, and leaves forms no one can send', async () => {
    const app = await open('/app');
    expect(app.forms).toHaveLength(1);
    expect(app.forms[0]).toMatchObject({ formless: true, submitLabel: 'Save', kind: 'data' });
    await app.ctx.close();
    const other = await open('/other');
    // Enter sends a form with no button only when it has one text box (the HTML rule); a "Save" button sends any.
    expect(other.forms.map((f) => [f.kind, f.submitLabel])).toEqual([['search', 'Search'], ['login', 'Log in'], ['account', 'Save'], ['search', ''], ['data', 'Save']]);
    await other.ctx.close();
  }, 60_000);
});

describe('a form found again', () => {
  it('is the same form while "Add tag" grows its numbered fields, and not another form with as many fields', async () => {
    const tags = (n: number) => Array.from({ length: n }, (_, i) => ({ type: 'text', name: '', label: `Customer tag ${i + 1}` }));
    const form = (fields: { type: string; name: string; label: string }[], submitLabel = 'Add customer tag') => signatureOf({ formless: true, method: 'post', submitLabel, fields }, '');
    expect(form(tags(4))).toBe(form(tags(3)));
    expect(form([{ type: 'text', name: 'tags[2]', label: '' }])).toBe(form([{ type: 'text', name: 'tags[0]', label: '' }, { type: 'text', name: 'tags[1]', label: '' }]));
    const unnamed = (n: number) => Array.from({ length: n }, () => ({ type: 'text', name: '', label: 'Name' }));
    expect(form(unnamed(2), 'Save')).not.toBe(form(unnamed(5), 'Save'));
    expect(form(tags(3), 'Add lead source')).not.toBe(form(tags(3)));
  });
});

describe('runFormCase', () => {
  it('an empty form is stopped by the browser, with every required field marked', async () => {
    const { ctx, p, forms } = await open('/contact');
    const f = forms[0]!;
    const r = await runFormCase(p, f, {}, { send: false });
    expect(r.attempted).toBe(false);
    expect(r.invalid.sort()).toEqual(['name', 'email', 'topic', 'message', 'terms'].map((n) => byName(f, n)).sort());
    await ctx.close();
  }, 60_000);

  it('a correct entry goes out; without permission Proov stops it, with permission the server answers', async () => {
    const valid = (f: FoundForm) => ({
      [byName(f, 'name')]: 'Proov Test',
      [byName(f, 'email')]: 'qa@proovqa.com',
      [byName(f, 'topic')]: 'sales',
      [byName(f, 'message')]: 'Hello',
      [byName(f, 'terms')]: true,
    });
    const before = posts.length;
    const a = await open('/contact');
    const stopped = await runFormCase(a.p, a.forms[0]!, valid(a.forms[0]!), { send: false });
    expect(stopped).toMatchObject({ attempted: true, stopped: true, invalid: [] });
    expect(posts.length).toBe(before); // nothing reached the server
    await a.ctx.close();

    const b = await open('/contact');
    const sent = await runFormCase(b.p, b.forms[0]!, valid(b.forms[0]!), { send: true, shot: true });
    // The form posts to its own address: a new page at the same address still counts as moving on.
    expect(sent).toMatchObject({ attempted: true, stopped: false, status: 200, navigated: true });
    expect(sent.messages).toContain('Thanks, we got your message');
    expect(sent.shot?.length).toBeGreaterThan(1000);
    expect(posts.length).toBe(before + 1);
    await b.ctx.close();
  }, 60_000);

  it('a press that adds a field changes the page; one wired to nothing does not', async () => {
    for (const [path, changed] of [['/add-row', true], ['/add-box', true], ['/dead-button', false]] as const) {
      const { ctx, p, forms } = await open(path);
      const r = await runFormCase(p, forms[0]!, { [forms[0]!.fields[0]!.key]: 'Proov Test' }, { send: false });
      expect(r, path).toMatchObject({ attempted: false, changed });
      await ctx.close();
    }
  }, 60_000);

  it('a form that asks "Press OK to proceed!" goes on as a person pressing OK, and what the dialog said is kept', async () => {
    const a = await open('/confirm-form');
    const f = a.forms[0]!;
    const o = await runFormCase(a.p, f, { [byName(f, 'name')]: 'Proov Test' }, { send: false });
    expect(o).toMatchObject({ attempted: true, stopped: true });
    expect(o.messages).toContain('Press OK to proceed!');
    await a.ctx.close();
  }, 60_000);

  it('a request that carries a field by its own name is the form\'s, however short the value (?quantity=1)', async () => {
    const a = await open('/cart-get');
    const f = a.forms[0]!;
    expect(f.submitLabel).toBe('Add to cart');
    const o = await runFormCase(a.p, f, { [byName(f, 'quantity')]: '1' }, { send: false });
    expect(o).toMatchObject({ attempted: true, stopped: true });
    await a.ctx.close();
  }, 60_000);

  it('when a case is over, the page is its own again: its next load goes through and the case\'s result stays', async () => {
    const a = await open('/dead-form');
    const f = a.forms[0]!;
    const o = await runFormCase(a.p, f, { [byName(f, 'name')]: 'Proov Test' }, { send: false });
    expect(o).toMatchObject({ attempted: false, stopped: false });
    await a.p.goto(`${base}/contact`);
    expect(await a.p.title()).toBe('t');
    expect(o).toMatchObject({ attempted: false, stopped: false });
    await a.ctx.close();
  }, 60_000);

  it('keeps a screen with the entry: after submit while the form still holds it, else as filled in', async () => {
    // The page refuses the entry and keeps it on screen: the shot after submit shows both.
    const a = await open('/js-form');
    const kept = await runFormCase(a.p, a.forms[0]!, { [byName(a.forms[0]!, 'email')]: 'not-an-email' }, { send: false, evidence: true });
    expect(kept.shot).toBeUndefined();
    expect(kept.evidence?.length).toBeGreaterThan(1000);
    await a.ctx.close();
    // The form moved on to a new page: the entry is only on the shot taken before submit.
    const b = await open('/contact');
    const f = b.forms[0]!;
    const moved = await runFormCase(b.p, f, { [byName(f, 'name')]: 'Mona Haddad', [byName(f, 'email')]: 'mona@example.com', [byName(f, 'topic')]: 'sales', [byName(f, 'message')]: 'Hello', [byName(f, 'terms')]: true }, { send: false, evidence: true });
    expect(moved.evidence?.length).toBeGreaterThan(1000);
    await b.ctx.close();
    // Not asked for: no screenshot is taken.
    const c = await open('/js-form');
    const none = await runFormCase(c.p, c.forms[0]!, { [byName(c.forms[0]!, 'email')]: 'not-an-email' }, { send: false });
    expect(none.evidence).toBeUndefined();
    await c.ctx.close();
  }, 60_000);

  it('covers only the field showing a saved number in its screenshot, however the page writes it', async () => {
    const entry = (f: FoundForm) => ({ [byName(f, 'name')]: 'Mona Haddad', [byName(f, 'phone')]: '050 000 0012', [byName(f, 'message')]: 'Hello' });
    const covered = async (hide: string[]) => {
      const { ctx, p, forms } = await open('/contact');
      const r = await runFormCase(p, forms[0]!, entry(forms[0]!), { send: false, evidence: true, hide });
      expect(r.evidence?.length).toBeGreaterThan(1000);
      const names = await p.locator('[data-proov-hide]').evaluateAll((els) => els.map((el) => el.getAttribute('name')));
      await ctx.close();
      return names;
    };
    expect(await covered(['+966500000012'])).toEqual(['phone']);
    expect(await covered(['0500000099'])).toEqual([]);
    // Too short to tell from other text: nothing is matched by it.
    expect(await covered(['0000012'])).toEqual([]);
  }, 60_000);

  it('sees an error message a script draws next to a field', async () => {
    const { ctx, p, forms } = await open('/js-form');
    const r = await runFormCase(p, forms[0]!, { [byName(forms[0]!, 'email')]: 'not-an-email' }, { send: false });
    expect(r.attempted).toBe(false);
    expect(r.invalid).toEqual([byName(forms[0]!, 'email')]);
    expect(r.messages).toContain('Enter a valid email');
    await ctx.close();
  }, 60_000);

  it('an app screen: Save is stopped without permission, and a server error shows with it', async () => {
    const a = await open('/app');
    const f = a.forms[0]!;
    expect(await runFormCase(a.p, f, { [byName(f, 'customer')]: 'Proov Test' }, { send: false })).toMatchObject({ attempted: true, stopped: true });
    await a.ctx.close();
    const b = await open('/app');
    expect(await runFormCase(b.p, b.forms[0]!, { [byName(b.forms[0]!, 'customer')]: 'Proov Test' }, { send: true })).toMatchObject({ attempted: true, status: 500 });
    await b.ctx.close();
  }, 60_000);

  it('a form that posts to a form service on another host: stopped without permission, sent with it; a beacon is never the form', async () => {
    const before = posts.length;
    const a = await open('/service');
    const f = a.forms[0]!;
    // Empty: the browser stops it. The beacon the page sends meanwhile is not the form's request,
    // and without permission it is stopped too.
    expect(await runFormCase(a.p, f, {}, { send: false })).toMatchObject({ attempted: false, stopped: false, invalid: [byName(f, 'email')] });
    expect(await runFormCase(a.p, f, { [byName(f, 'email')]: 'qa@proovqa.com' }, { send: false })).toMatchObject({ attempted: true, stopped: true });
    expect(servicePosts).toEqual([]);
    expect(posts.length).toBe(before);
    await a.ctx.close();

    const b = await open('/service');
    // With permission the beacon goes through — proof it was sent above — and still is not the form.
    expect(await runFormCase(b.p, b.forms[0]!, {}, { send: true })).toMatchObject({ attempted: false });
    await expect.poll(() => posts.slice(before).map((x) => x.path)).toEqual(['/collect']);
    const sent = await runFormCase(b.p, b.forms[0]!, { [byName(b.forms[0]!, 'email')]: 'qa@proovqa.com' }, { send: true });
    expect(sent).toMatchObject({ attempted: true, stopped: false, status: 200, navigated: true });
    expect(servicePosts).toEqual(['POST /f/abc']);
    await b.ctx.close();
  }, 60_000);

  it('a newsletter that subscribes with a GET (JSONP): the entry never leaves without permission, and is the form’s request with it', async () => {
    const a = await open('/jsonp');
    const f = a.forms[0]!;
    expect(await runFormCase(a.p, f, { [byName(f, 'email')]: 'qa@proovqa.com' }, { send: false })).toMatchObject({ attempted: true, stopped: true });
    expect(gets).toEqual([]);
    await a.ctx.close();
    const b = await open('/jsonp');
    const sent = await runFormCase(b.p, b.forms[0]!, { [byName(b.forms[0]!, 'email')]: 'qa@proovqa.com' }, { send: true });
    expect(sent).toMatchObject({ attempted: true, stopped: false, status: 200 });
    expect(sent.messages).toContain('You are on the list');
    expect(gets).toEqual(['/subscribe?email=qa%40proovqa.com&c=subscribed']);
    await b.ctx.close();
  }, 60_000);

  it('a page that saves while you type: nothing is saved without permission', async () => {
    const before = posts.length;
    const { ctx, p, forms } = await open('/autosave');
    const r = await runFormCase(p, forms[0]!, { [byName(forms[0]!, 'note')]: 'Proov test note' }, { send: false });
    expect(r).toMatchObject({ attempted: true, stopped: true, scriptErrors: [] });
    expect(posts.length).toBe(before);
    await ctx.close();
    // With permission the drafts do go out — proof they were stopped above.
    const b = await open('/autosave');
    await runFormCase(b.p, b.forms[0]!, { [byName(b.forms[0]!, 'note')]: 'Proov test note' }, { send: true });
    expect(posts.slice(before).map((x) => x.path)).toContain('/api/draft');
    await b.ctx.close();
  }, 60_000);

  it('uploads: the field’s accept types are read; a wrong-type file is stopped by the page, an image goes out', async () => {
    const files = { 'wrong-type': { name: 'proov-test.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') } };
    const png = { name: 'proov-test.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') };
    const a = await open('/upload');
    const f = a.forms[0]!;
    expect(f.fields[0]).toMatchObject({ type: 'file', accept: 'image/*', required: true });
    const wrong = await runFormCase(a.p, f, { [byName(f, 'photo')]: 'wrong-type' }, { send: false, file: png, files });
    expect(wrong).toMatchObject({ attempted: false });
    expect(wrong.messages).toContain('Please choose an image');
    await a.ctx.close();
    const b = await open('/upload');
    expect(await runFormCase(b.p, b.forms[0]!, { [byName(b.forms[0]!, 'photo')]: true }, { send: false, file: png, files })).toMatchObject({ attempted: true, stopped: true });
    await b.ctx.close();
  }, 60_000);
});

describe('a script error when a form is sent', () => {
  const sent = async (path: string, name: string) => {
    const a = await open(path);
    try {
      const f = a.forms[0]!;
      return (await runFormCase(a.p, f, { [byName(f, name)]: 'word' }, { send: true })).scriptErrors;
    } finally {
      await a.ctx.close();
    }
  };

  it("is the form's when its own code throws it; not what the page throws on opening anyway, nor another host's script", async () => {
    expect(await sent('/handler-error', 'q')).toEqual(['notDefinedOnThisPage is not defined']);
    expect(await sent('/theme-search', 's')).toEqual([]);
    expect(await sent('/widget-on-send', 'q')).toEqual([]);
  }, 90_000);
});

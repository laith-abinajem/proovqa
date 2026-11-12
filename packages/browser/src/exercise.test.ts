// Clicking controls on a real page: a click the page answers with an error message or that the
// site's server fails is reported; one whose error comes from a write Proov blocked is not.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ERROR_WORDING, errorAfterClick, exerciseElements } from './exercise.js';
import { BrowserSession } from './session.js';

let server: Server;
let base = '';
const session = new BrowserSession();

const APP = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>app</title></head><body>
<p class="hint">If something went wrong before, reload.</p>
<button id="toast" onclick="const d=document.createElement('div');d.className='toast toast-error';d.textContent='Something went wrong. Please try again.';document.body.append(d)">Refresh list</button>
<button id="server" onclick="fetch('/api/report').then(r=>{document.getElementById('out').textContent='status '+r.status})">Load report</button>
<button id="write" onclick="fetch('/api/save',{method:'POST'}).catch(()=>{const d=document.createElement('div');d.setAttribute('role','alert');d.textContent='Failed to save changes';document.body.append(d)})">Save view</button>
<button id="fine" onclick="document.getElementById('out').textContent='Done'">Show total</button>
<p id="out"></p>
</body></html>`;

// Named anchors (a headline's link target), a pointer-styled <a> that does nothing, and an icon whose SVG has a style sheet.
const ANCHORS = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>news</title></head><body>
<h2><a name="bill">New! Online Bill Pay</a></h2><p>We now offer bill pay.</p>
<a style="cursor:pointer">Pointer link</a>
<button style="width:30px;height:30px"><svg width="20" height="20"><style>.cls{fill:#fff}</style><rect width="20" height="20" class="cls"/></svg></button>
</body></html>`;

let toggleWrites = 0;
// Sort lists in a <form> with no button and no box to press Enter in: they act as they are used.
const FORM_TOGGLES_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>sort</title></head><body><div id="list">By name</div>
<form><label>Order by <select onchange="document.getElementById('list').textContent='By price'"><option>Name</option><option>Price</option></select></label></form>
<form><label>Broken order <select><option>Name</option><option>Price</option></select></label></form></body></html>`;
const TOGGLES_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>toggles</title></head><body>
<div id="list"></div>
<label><input id="works" type="checkbox"> Working filter</label>
<label><input id="saves" type="checkbox" onchange="fetch('/api/saved',{method:'POST'})"> Saved setting</label>
<label><input id="theme" type="checkbox" onchange="document.documentElement.className='dark'"> Dark mode</label>
<label><input id="all" type="checkbox" onchange="document.getElementById('row').checked=this.checked"> Select all</label>
<table><tr><td><input id="row" type="checkbox" aria-label="Row"></td></tr></table>
<label>Sort <select id="sort" onchange="document.getElementById('list').textContent='Sorted'"><option>A</option><option>B</option></select></label>
<label>Broken sort <select id="bad"><option>A</option><option>B</option></select></label>
<div id="redraw"></div>
<label>Actions <select id="danger"><option>Choose</option><option>Delete account</option></select></label>
<form><label><input type="checkbox"> Inside a form</label><button>Save</button></form>
<script>
  document.getElementById('works').onchange = (e) => { document.getElementById('list').textContent = e.target.checked ? 'Old intranet' : ''; };
  // Draws itself again the same whatever the box says, the way a list with a broken filter does.
  const redraw = (checked) => { document.getElementById('redraw').innerHTML = '<label><input id="broken" type="checkbox"' + (checked ? ' checked' : '') + '> Broken filter</label><p>Website refresh</p>'; document.getElementById('broken').onchange = (e) => redraw(e.target.checked); };
  redraw(false);
</script>
</body></html>`;

// A compare list that holds two products, kept in the tab: a third Compare does nothing while two are in it. Print list
// does nothing at all; Rename asks for a name, which Proov's dialog answer leaves unchanged.
const COMPARE_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>compare</title></head><body><p id="bar"></p>
${[1, 2, 3].map((id) => `<button class="btn cmp compare-btn position-absolute top-0 start-0 m-2" title="Compare" aria-label="Compare" aria-pressed="false" data-id="${id}">&#9878;</button>`).join('')}
<button class="btn btn-outline-secondary print-list-button float-end ms-2 mt-3 d-md-inline-block" type="button">Print list</button>
<button onclick="const n = prompt('New name', 'list'); if (n) document.getElementById('bar').textContent = n">Rename</button>
<script>
  const ids = () => JSON.parse(sessionStorage.getItem('compare_ids') || '[]');
  const draw = () => {
    for (const b of document.querySelectorAll('.cmp')) b.setAttribute('aria-pressed', String(ids().includes(b.dataset.id)));
    document.getElementById('bar').textContent = ids().length ? 'Comparing ' + ids().length : '';
  };
  for (const b of document.querySelectorAll('.cmp')) b.onclick = () => {
    const list = ids();
    if (list.includes(b.dataset.id)) list.splice(list.indexOf(b.dataset.id), 1);
    else if (list.length < 2) list.push(b.dataset.id);
    else return;
    sessionStorage.setItem('compare_ids', JSON.stringify(list));
    draw();
  };
  draw();
</script></body></html>`;

// A quantity box as Angular keeps it: Increase sets the box's value, which changes no markup; Decrease does nothing at 1, its minimum.
// Print list does nothing, nor do the guests stepper's buttons, whatever the number.
const QUANTITY_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>quantity</title></head><body>
<div class="input-group quantity"><button id="btn-decrease-quantity" aria-label="Decrease quantity">-</button><input id="quantity-input" type="number" value="1" min="1"><button id="btn-increase-quantity" aria-label="Increase quantity">+</button></div>
<button type="button">Print list</button>
<div><button>Fewer guests</button><input type="number" min="0" max="9" value="0" aria-label="Guests"><button>More guests</button></div>
<script>
  const box = document.getElementById('quantity-input');
  document.getElementById('btn-increase-quantity').onclick = () => { box.value = String(Number(box.value) + 1); };
  document.getElementById('btn-decrease-quantity').onclick = () => { box.value = String(Math.max(1, Number(box.value) - 1)); };
</script></body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/quantity') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(QUANTITY_PAGE);
    if (req.url === '/api/report') return res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"boom"}');
    if (req.url === '/api/save') return res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    if (req.url === '/anchors') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(ANCHORS);
    if (req.url === '/toggles') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(TOGGLES_PAGE);
    if (req.url === '/form-toggles') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(FORM_TOGGLES_PAGE);
    if (req.url === '/compare') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(COMPARE_PAGE);
    if (req.url === '/api/saved') {
      toggleWrites++;
      return res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(APP);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  server.close();
});

describe('failure wording', () => {
  it('matches what failed actions say, in English and Arabic, and not field hints', () => {
    for (const s of ['Something went wrong', 'An unexpected error occurred', 'Failed to save changes', "Couldn't load customers", 'Unable to complete the request', 'حدث خطأ ما', 'تعذر الحفظ', 'فشل في التحميل']) {
      expect(ERROR_WORDING.test(s), s).toBe(true);
    }
    for (const s of ['Error messages are shown in red', 'Report an error', 'This field is required', 'خطأ إملائي؟ أخبرنا']) {
      expect(ERROR_WORDING.test(s), s).toBe(false);
    }
  });

  it('an error after a write Proov blocked is never reported', () => {
    expect(errorAfterClick('Save', '#s', { newErrors: ['Failed to save'], failed: [], blocked: true })).toBeNull();
    expect(errorAfterClick('Save', '#s', { newErrors: [], failed: [], blocked: false })).toBeNull();
    expect(errorAfterClick('Load', '#l', { newErrors: [], failed: [{ url: 'https://a.test/api', status: 503 }], blocked: false })?.severity).toBe('S2');
  });
});

describe('what counts as a control', () => {
  it('a named anchor is a link target, not a control; a control is named by the text it shows', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const page = await ctx.newPage();
      await page.goto(`${base}/anchors`, { waitUntil: 'load' });
      const r = await exerciseElements(page, `${base}/anchors`, { envType: 'test', allowPrivate: true, permittedForms: [] });
      const titles = r.candidates.map((c) => c.title);
      expect(titles).toContain('Control does nothing when clicked: "Pointer link"');
      expect(titles.join(' ')).not.toMatch(/Online Bill Pay|\{/);
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

describe('filters and toggles', () => {
  it('a control whose use changes nothing is put to a person; one that does something is not, however little it shows', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const page = await ctx.newPage();
      await page.goto(`${base}/toggles`, { waitUntil: 'load' });
      const r = await exerciseElements(page, `${base}/toggles`, { envType: 'test', allowPrivate: true, permittedForms: [] });
      const dead = r.candidates.filter((c) => c.ruleId === 'ui-dead-click');
      expect(dead.map((c) => c.title).sort()).toEqual(['Control does nothing when clicked: "Broken filter"', 'Control does nothing when clicked: "Broken sort"']);
      expect(dead[0]).toMatchObject({ needsReview: true });
      expect(r.skipped).toEqual([{ label: 'Actions', reason: 'destructive-only-on-own-records' }]);
      // On a test site too: trying to write counts as doing something, and nothing is sent.
      expect(toggleWrites).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 90_000);

  it('a sort list in a form no one can send is used like any other list', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const page = await ctx.newPage();
      await page.goto(`${base}/form-toggles`, { waitUntil: 'load' });
      const r = await exerciseElements(page, `${base}/form-toggles`, { envType: 'test', allowPrivate: true, permittedForms: [] });
      expect(r.candidates.filter((c) => c.ruleId === 'ui-dead-click').map((c) => c.title)).toEqual(['Control does nothing when clicked: "Broken order"']);
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

describe('what Proov leaves behind with its own clicks', () => {
  it('a control is judged on the page as it opened; a dialog it opens is something it did, focus landing on it is not', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const page = await ctx.newPage();
      await page.goto(`${base}/compare`, { waitUntil: 'load' });
      const r = await exerciseElements(page, `${base}/compare`, { envType: 'test', allowPrivate: true, permittedForms: [] });
      expect(r.tested).toBe(5);
      expect(r.candidates.filter((c) => c.ruleId === 'ui-dead-click').map((c) => c.title)).toEqual(['Control does nothing when clicked: "Print list"']);
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

describe('what a click changes', () => {
  it('a value a script sets in a box is a change a person sees; a stepper at its limit is tried a step inside before it is called dead', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const page = await ctx.newPage();
      await page.goto(`${base}/quantity`, { waitUntil: 'load' });
      const r = await exerciseElements(page, `${base}/quantity`, { envType: 'test', allowPrivate: true, permittedForms: [] });
      const dead = r.candidates.filter((c) => c.ruleId === 'ui-dead-click').map((c) => c.title.replace('Control does nothing when clicked: ', ''));
      expect(dead).toEqual(['"Print list"', '"Fewer guests"', '"More guests"']);
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

describe('error after a click', () => {
  it('reports the new error message and the server failure, twice each; not the blocked write or the text already there', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const page = await ctx.newPage();
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      const r = await exerciseElements(page, page.url(), { envType: 'production', allowPrivate: true });
      const errors = r.candidates.filter((c) => c.ruleId === 'ui-error-after-click');
      expect(errors.map((c) => c.title).sort()).toEqual(['Clicking "Load report" ends in an error', 'Clicking "Refresh list" ends in an error']);
      expect(errors.every((c) => c.reproductions === 2)).toBe(true);
      // Each control clicked was watched for an error message afterwards.
      expect(r.clicked).toBeGreaterThanOrEqual(2);
      expect(errors.find((c) => c.title.includes('Refresh'))?.detail).toBe('The page showed: "Something went wrong. Please try again.".');
      expect(errors.find((c) => c.title.includes('Load report'))?.detail).toBe(`The site's server answered HTTP 500 for ${base}/api/report.`);
      // "Save view" posted, Proov blocked it on production, and the page said it failed: Proov's doing.
      expect(r.candidates.some((c) => c.title.includes('Save view'))).toBe(false);
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

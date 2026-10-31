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

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/api/report') return res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"boom"}');
    if (req.url === '/api/save') return res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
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
      expect(errors.find((c) => c.title.includes('Refresh'))?.detail).toBe('The page showed: "Something went wrong. Please try again.".');
      expect(errors.find((c) => c.title.includes('Load report'))?.detail).toBe(`The site's server answered HTTP 500 for ${base}/api/report.`);
      // "Save view" posted, Proov blocked it on production, and the page said it failed: Proov's doing.
      expect(r.candidates.some((c) => c.title.includes('Save view'))).toBe(false);
    } finally {
      await ctx.close();
    }
  }, 90_000);
});

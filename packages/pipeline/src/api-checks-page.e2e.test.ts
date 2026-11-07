// An API call that answers an HTML page, in a real browser: only what a person sees on it goes to the AI
// review, whatever the page's HTML does to a parser.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { BrowserSession } from '@proov/browser';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runApiChecks } from './api-checks.js';

// Each word below is something a person cannot see on the page. A close tag in capitals, a <pre> and an
// unclosed comment each make an HTML parser hand back raw markup.
const HIDDEN_WORDS = ['in-script', 'in-style', 'hidden-input', 'field-value', 'in-comment', 'hidden-in-pre', 'script-in-pre', 'hidden-attribute', 'display-none', 'css-class', 'textarea-hidden', 'alt-text', 'title-attribute', 'aria-attribute', 'no-script', 'in-template', 'after-unclosed'];
const PAGE = `<!doctype html><html><head><title>Shop</title>
<script>var a = "in-script";</SCRIPT >
<style>.gone { display: none } /* in-style */</style></head><body>
<h1>Best sellers</h1><p>Lantern</p>
<input type="hidden" name="csrf" value="hidden-input">
<input name="q" value="field-value">
<!-- in-comment -->
<pre>Shown in pre <input type="hidden" value="hidden-in-pre"><script>var b = "script-in-pre";</script></pre>
<div hidden>hidden-attribute</div>
<div style="display:none">display-none</div>
<div class="gone">css-class</div>
<textarea hidden>textarea-hidden</textarea>
<img alt="alt-text" src="data:,"><a href="/x" title="title-attribute" aria-label="aria-attribute">A link</a>
<noscript>no-script</noscript>
<template>in-template</template>
<p>Last line</p>
<!-- after-unclosed
</body></html>`;

let server: Server;
let base = '';
const session = new BrowserSession();

beforeAll(async () => {
  server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 120_000);

afterAll(async () => {
  await session.close();
  await new Promise((r) => server.close(r));
});

async function reviewed() {
  const heard: (string | null)[] = [];
  const runs = await runApiChecks({
    checks: [{ name: 'Home', method: 'GET', url: `${base}/`, verify: 'It shows the best sellers' }],
    sweep: [],
    newContext: () => session.newContext({ allowPrivate: true }),
    allowWrites: false,
    origin: base,
    site: `${base}/`,
    headers: {},
    landingOf: () => undefined,
    refuse: () => null,
    reviewPass: async (_c, _s, answer) => (heard.push(answer), { tests: true }),
  });
  return { said: heard[0], run: runs[0]! };
}

describe('an API call that answers an HTML page', () => {
  it('the review reads what a person sees, and nothing else of the page', async () => {
    const { said, run } = await reviewed();
    expect(run.result.outcome).toBe('passed');
    for (const shown of ['Best sellers', 'Lantern', 'Shown in pre', 'A link', 'Last line']) expect(said).toContain(shown);
    expect(said).not.toMatch(/[<>]/);
    for (const word of HIDDEN_WORDS) expect(said).not.toContain(word);
  }, 60_000);
});

// Needs Chromium: a tab a page opens has none of the guards set on Proov's own page, so it sends nothing.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exerciseElements } from './exercise.js';
import { BrowserSession } from './session.js';

const session = new BrowserSession();
const writes: string[] = [];
let server: Server;
let base = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.method !== 'GET') writes.push(`${req.method} ${req.url}`);
    res.setHeader('content-type', 'text/html');
    // A button outside its form, which posts into a new tab; a box that opens a tab with no way back to its opener.
    if (req.url === '/')
      return res.end(`<!doctype html><title>Shop</title>
<form id="f" method="post" action="/orders/place" target="_blank"><input name="q" value="1"></form>
<p>Shop</p><button form="f" type="submit">Show more</button>
<div onclick="window.open('/reveal','_blank','noopener')" style="width:60px;height:20px;cursor:pointer">Details</div>`);
    res.end('<p>ok</p>');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  await session.open();
}, 60_000);
afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('a tab a page opens', () => {
  it('sends nothing, a form posted into it included, and is closed', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const page = await ctx.newPage();
      await page.goto(base);
      await exerciseElements(page, base, { envType: 'production', allowPrivate: true, budgetMs: 20_000 });
      await page.waitForTimeout(1500);
      expect(writes).toEqual([]);
      expect(ctx.pages().filter((p) => p !== page)).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 60_000);
});

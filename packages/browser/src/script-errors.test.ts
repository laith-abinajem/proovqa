import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserSession, scanPageInBrowser } from './index.js';

// The page is on 127.0.0.1; its "widget" comes from localhost, another host on the same machine.
const PAGE = (port: number) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>errors</title></head><body><p>Shop</p>
<script>throw new Error('theme broke')</script>
<script>throw new Error('theme broke')</script>
<script>Promise.reject(undefined)</script>
<script>fetch('/api/room/1').then((r) => r.json())</script>
<script src="http://localhost:${port}/widget.js"></script>
<iframe sandbox="allow-scripts" srcdoc="<script>throw new Error('ad frame broke')</script>"></iframe>
</body></html>`;

let server: Server;
let port = 0;
const session = new BrowserSession();

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/widget.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end("throw new Error('widget broke')");
    if (req.url === '/sw.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end('self.onfetch = () => {};');
    if (req.url === '/api/room/1') return res.writeHead(500, { 'content-type': 'text/plain' }).end('Internal Server Error');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE(port));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  server.close();
});

describe('script errors in Chromium', () => {
  it("the page's own errors, with or without a script named, are the site's; a widget's and an embedded frame's are another party's", async () => {
    const r = await scanPageInBrowser(session, `http://127.0.0.1:${port}/`, { allowPrivate: true, light: true, screenshots: false });
    const errors = r.candidates.filter((c) => c.ruleId.startsWith('js-')).map((c) => `${c.ruleId} | ${c.title}`);
    expect(errors.filter((e) => e.startsWith('js-third-party-error'))).toEqual([
      'js-third-party-error | Third-party script error (localhost): widget broke',
      'js-third-party-error | Third-party script error (an embedded frame): ad frame broke',
    ]);
    const own = errors.filter((e) => e.startsWith('js-uncaught-error'));
    expect(own).toHaveLength(3);
    expect(own).toContain('js-uncaught-error | Uncaught JavaScript error: theme broke');
    expect(own.some((e) => /is not valid JSON/.test(e))).toBe(true);
  }, 90_000);

  it('Proov still blocks service workers, without throwing in a frame where none can register', async () => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const page = await ctx.newPage();
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
      const registered = await page.evaluate(async () => {
        await navigator.serviceWorker.register('/sw.js');
        return (await navigator.serviceWorker.getRegistrations()).length;
      });
      expect(registered).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 60_000);
});

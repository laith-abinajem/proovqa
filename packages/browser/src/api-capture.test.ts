import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { redactUrl, shapeOf, stackTraceIn } from './api-capture.js';
import { scanPageInBrowser } from './index.js';
import { BrowserSession } from './session.js';

let server: Server;
let base = '';
let other = '';
const session = new BrowserSession();

beforeAll(async () => {
  server = createServer((req, res) => {
    const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (req.url === '/api/me') return json(200, { id: 7, email: 'qa@proovqa.com', password_hash: '$2b$10$abcdefghijklmnopqrstuv', roles: ['admin'], address: { city: 'Amman' } });
    if (req.url === '/api/boom') return res.writeHead(500, { 'content-type': 'text/plain' }).end('TypeError: x is undefined\n    at getOrder (/srv/app/node_modules/orders/index.js:41:13)');
    if (req.url?.startsWith('/api/feed')) return json(200, [{ title: 'a', price: 1 }]);
    if (req.url === '/') {
      return res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><html lang="en"><head><title>t</title></head><body><h1>Home</h1>
        <script>Promise.all([fetch('/api/me'), fetch('/api/boom'), fetch('/api/feed?token=abcdefghijk123&page=2'), fetch('${other}/api/elsewhere').catch(() => null)]).then(() => (document.title = 'done'));</script></body></html>`);
    }
    return json(200, {});
  });
  await new Promise<void>((r) => server.listen(0, r));
  const port = (server.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}`;
  // The same server under another host name: a third party for the page.
  other = `http://localhost:${port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('api capture helpers', () => {
  it('structure without values; secret fields named and left out', () => {
    const secrets = new Set<string>();
    expect(shapeOf({ id: 1, user: { name: 'a', password: 'x', salt: '' }, items: [{ sku: 's', qty: 2 }], none: null }, secrets)).toEqual({
      id: 'number',
      user: 'object',
      'user.name': 'string',
      items: 'array',
      'items[]': 'object',
      'items[].sku': 'string',
      'items[].qty': 'number',
      none: 'null',
    });
    expect([...secrets]).toEqual(['password']); // an empty salt carries nothing
  });

  it('a translation file\'s password label is no secret; a hash or a card number is', () => {
    const secrets = new Set<string>();
    shapeOf({ pages: { profile: { password: 'Password' } }, fields: { password: { label: 'Password', placeholder: 'Your password' } }, de: { password: 'Passwort' }, zh: { password: '密码' }, ja: { password: 'パスワード' }, hi: { password: 'पासवर्ड' }, flags: { password: true } }, secrets);
    expect([...secrets]).toEqual([]);
    shapeOf({ User: { id: 1, password: '0192023a7bbd73250516f069df18b500' }, card: { card_number: 4242424242424242 } }, secrets);
    expect([...secrets]).toEqual(['password', 'card_number']);
  });

  it('credential values in the address are redacted; short or ordinary values are not', () => {
    expect(redactUrl('https://s.test/api?access_token=abcdefghij12&page=2&key=ab')).toEqual({ url: 'https://s.test/api?access_token=redacted&page=2&key=ab', params: ['access_token'] });
  });

  it('Socket.IO\'s session id is redacted but not reported: its protocol puts it in the address', () => {
    expect(redactUrl('https://s.test/socket.io/?EIO=4&transport=polling&sid=Xq3kLm9PzA0bC1dE')).toEqual({ url: 'https://s.test/socket.io/?EIO=4&transport=polling&sid=redacted', params: [] });
    expect(redactUrl('https://s.test/api/poll?sid=Xq3kLm9PzA0bC1dE').params).toEqual(['sid']);
  });

  it('names what an error answer gives away', () => {
    expect(stackTraceIn('Traceback (most recent call last):\n  File "app.py"')).toBe('Python traceback');
    expect(stackTraceIn('SQLSTATE[42S02]: Base table not found')).toBe('database error');
    expect(stackTraceIn('{"error":"Not found"}')).toBeUndefined();
  });
});

describe('page pass', () => {
  it('records the site’s own API calls with structure, leaks and timing — and ignores other hosts', async () => {
    const r = await scanPageInBrowser(session, `${base}/`, { allowPrivate: true, light: true, screenshots: false });
    const by = Object.fromEntries(r.api.map((c) => [new URL(c.url).pathname, c]));
    expect(Object.keys(by).sort()).toEqual(['/api/boom', '/api/feed', '/api/me']);
    expect(by['/api/me']).toMatchObject({ method: 'GET', status: 200, contentType: 'application/json', secretFields: ['password_hash'] });
    expect(by['/api/me']!.shape).toMatchObject({ id: 'number', email: 'string', 'roles[]': 'string', 'address.city': 'string' });
    expect(JSON.stringify(r.api)).not.toContain('$2b$10$');
    expect(by['/api/boom']).toMatchObject({ status: 500, stackTrace: 'JavaScript stack trace' });
    expect(by['/api/feed']).toMatchObject({ credentialParams: ['token'], url: `${base}/api/feed?token=redacted&page=2` });
    expect(typeof by['/api/feed']!.ms).toBe('number');
  }, 60_000);
});

import { lookup } from 'node:dns';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startEgressProxy, type EgressProxy } from './egress-proxy.js';

let site: Server;
let sitePort = 0;
const hits: string[] = [];
let strict: EgressProxy;
let open: EgressProxy;
const portOf = (p: EgressProxy) => Number(new URL(p.url).port);

beforeAll(async () => {
  site = createServer((req, res) => {
    hits.push(req.url ?? '');
    res.writeHead(200, { 'content-type': 'text/plain' }).end('inside');
  });
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
  sitePort = (site.address() as AddressInfo).port;
  strict = await startEgressProxy();
  // The same proxy with nothing refused, to show what goes through is carried whole.
  open = await startEgressProxy({ blocked: () => false, lookup: lookup as never });
});
afterAll(async () => {
  await strict.close();
  await open.close();
  await new Promise<void>((r) => site.close(() => r()));
});

/** An http request through the proxy, as a browser sends one: the whole address as its path. */
const viaProxy = (proxy: EgressProxy, url: string) =>
  new Promise<{ status: number; body: string }>((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port: portOf(proxy), path: url, headers: { host: new URL(url).host } }, (res) => {
      let body = '';
      res.on('data', (c: Buffer) => (body += c.toString()));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    r.on('error', reject);
    r.end();
  });

/** A tunnel through the proxy, as a browser opens one for https and WebSockets; what came back on it. */
const tunnel = (proxy: EgressProxy, target: string, send: string) =>
  new Promise<{ status: number; answer: string }>((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port: portOf(proxy), method: 'CONNECT', path: target });
    r.on('connect', (res, socket: Socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        return resolve({ status: res.statusCode ?? 0, answer: '' });
      }
      let answer = '';
      socket.on('data', (c: Buffer) => (answer += c.toString()));
      socket.on('end', () => resolve({ status: 200, answer }));
      socket.write(send);
    });
    r.on('error', reject);
    r.end();
  });

describe('the way out for a browser that may not reach private addresses', () => {
  it('refuses this machine by address and by name, for a page and for a tunnel, and nothing reaches it', async () => {
    hits.length = 0;
    expect((await viaProxy(strict, `http://127.0.0.1:${sitePort}/page`)).status).toBe(403);
    expect((await viaProxy(strict, `http://localhost:${sitePort}/page`)).status).toBe(403);
    expect((await tunnel(strict, `127.0.0.1:${sitePort}`, '')).status).toBe(403);
    expect((await tunnel(strict, `localhost:${sitePort}`, '')).status).toBe(403);
    expect((await tunnel(strict, `[::1]:${sitePort}`, '')).status).toBe(403);
    // A port no address has is refused, and the proxy keeps running.
    expect((await tunnel(strict, 'shop.test:99999', '')).status).toBe(403);
    expect((await tunnel(strict, 'shop.test:0', '')).status).toBe(403);
    expect(hits).toEqual([]);
  });

  it('carries a page and a tunnel whole when the address is allowed', async () => {
    expect(await viaProxy(open, `http://127.0.0.1:${sitePort}/page`)).toEqual({ status: 200, body: 'inside' });
    const t = await tunnel(open, `127.0.0.1:${sitePort}`, `GET /tunnelled HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
    expect(t.status).toBe(200);
    expect(t.answer).toContain('inside');
    expect(hits).toEqual(['/page', '/tunnelled']);
  });
});

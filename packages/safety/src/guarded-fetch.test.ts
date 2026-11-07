import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { guardedFetch } from './guarded-fetch.js';

let server: Server;
let port = 0;
const hits: string[] = [];
beforeAll(async () => {
  server = createServer((req, res) => {
    hits.push(req.url ?? '');
    res.writeHead(200, { 'content-type': 'text/plain' }).end('inside');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

const why = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'answered';
  } catch (e) {
    return String((e as { cause?: { code?: string } }).cause?.code ?? (e as Error).message);
  }
};

describe('a fetch that reaches only public addresses', () => {
  it('refuses this machine by name, by address and by an address written as one number, and sends nothing', async () => {
    const f = guardedFetch();
    hits.length = 0;
    for (const host of ['localhost', '127.0.0.1', '2130706433', '[::ffff:127.0.0.1]']) expect(await why(f(`http://${host}:${port}/secret`)), host).toBe('EPROOVPRIVATE');
    expect(hits).toEqual([]);
  });

  it('in local development it is the plain fetch, and reaches this machine', async () => {
    const r = await guardedFetch({ allowPrivate: true })(`http://127.0.0.1:${port}/ok`);
    expect([r.status, await r.text()]).toEqual([200, 'inside']);
  });
});

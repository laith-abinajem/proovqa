import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recordPage } from './evidence.js';
import { BrowserSession } from './session.js';

let server: Server;
let base = '';
const session = new BrowserSession();

beforeAll(async () => {
  server = createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>t</title><body style="height:3000px"><h1>Long page</h1></body>`));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 60_000);

afterAll(async () => {
  await session.close();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('recordPage', () => {
  it('records a WebM video and a Playwright trace of the page', async () => {
    const r = await recordPage(session, `${base}/`, { allowPrivate: true });
    expect(r.video?.subarray(0, 4)).toEqual(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])); // WebM / Matroska
    expect(r.trace?.subarray(0, 2).toString()).toBe('PK'); // zip
    expect(r.trace!.length).toBeGreaterThan(1000);
  }, 60_000);
});

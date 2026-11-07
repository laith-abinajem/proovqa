// A start page that sends Proov to another site (needs Postgres and Chromium): the owner's permissions stay behind.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createScan } from './project.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-moved-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
const posts: string[] = [];
let server: Server;
let port = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.method !== 'GET') posts.push(`${req.method} ${req.url}`);
    // Asked by its name, the site sends visitors to the same machine by its address: another host, so another site.
    if ((req.headers.host ?? '').startsWith('localhost')) return res.writeHead(302, { location: `http://127.0.0.1:${port}/` }).end();
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end('<!doctype html><html lang="en"><head><title>Contact</title></head><body><main><h1>Contact</h1><form method="post" action="/send"><label>Email <input type="email" name="email" required></label><button>Send</button></form></main></body></html>');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
  await freshSite(db, `http://localhost:${port}/`);
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

describe('a start page that sends Proov to another site', () => {
  it('is tested as a visitor sees it: nothing is sent, and the scan says why', async () => {
    const scanId = await createScan(db, `http://localhost:${port}/`, { maxPages: 2, maxFullPages: 1, envType: 'test', submitForms: true, conditions: false, journeys: false });
    const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 2, maxFullPages: 1 } });
    expect(out.status).toBe('done');
    const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    expect((row!.coverage as { notCovered: string[] }).notCovered.join('\n')).toContain(`sent Proov to 127.0.0.1:${port}, another site`);
    expect(posts).toEqual([]);
  }, 300_000);
});

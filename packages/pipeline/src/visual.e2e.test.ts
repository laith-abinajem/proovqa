// End to end: two scans of the same site; between them the /about page is redesigned and the
// home page stays the same. The second scan must say /about looks very different (with a picture
// marking the change) and the home page did not change. Needs Postgres (proov_test) and Chromium.

import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createScan } from './project.js';
import { buildReportData } from './report-data.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-visual-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
let server: Server;
let base = '';
let redesigned = false;

const doc = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta name="description" content="Visual test"><style>body{margin:0;font-family:sans-serif}</style></head><body><nav><a href="/">Home</a> <a href="/about">About</a></nav><main>${body}</main></body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const send = (html: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
    if (req.url === '/') return send(doc('Home', '<h1>Home</h1><p>Nothing changes here.</p>'));
    if (req.url === '/about')
      return send(
        doc(
          'About',
          redesigned
            ? '<div style="background:#123a7a;color:#fff;height:100vh;padding:40px"><h1>About us — new look</h1></div>'
            : '<h1>About</h1><p>We are a small shop.</p>',
        ),
      );
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await freshSite(db, base);
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

const scanOnce = async () => {
  const scanId = await createScan(db, `${base}/`, { maxPages: 4, maxFullPages: 2, envType: 'test' });
  const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 4, maxFullPages: 2 } });
  expect(out.status).toBe('done');
  return scanId;
};

describe('what looks different since the last scan (end to end)', () => {
  it('measures the change per page and marks it', async () => {
    const first = await scanOnce();
    redesigned = true;
    const second = await scanOnce();

    const rows = await db
      .select({ url: schema.pages.url, visual: schema.pageResults.visual })
      .from(schema.pageResults)
      .innerJoin(schema.pages, eq(schema.pages.id, schema.pageResults.pageId))
      .where(eq(schema.pageResults.scanId, second));
    const about = rows.find((r) => r.url === `${base}/about`)!.visual!;
    const home = rows.find((r) => r.url === `${base}/`)!.visual!;
    expect(about.previousScanId).toBe(first);
    const aboutDesktop = about.shots.find((s) => s.viewport === 'desktop')!;
    expect(aboutDesktop.changedPercent).toBeGreaterThan(30);
    expect(aboutDesktop.diffKey).toBeDefined();
    expect(await storage.get(aboutDesktop.diffKey!)).not.toBeNull();
    expect(home.shots.find((s) => s.viewport === 'desktop')!.changedPercent).toBeLessThan(0.5);

    const report = await buildReportData(db, second, { assetSrc: (k) => `/artifacts/${k}`, hideSecurity: false });
    const page = report!.pages!.find((p) => p.url === `${base}/about`)!;
    expect(page.visual!.shots.find((s) => s.viewport === 'desktop')).toMatchObject({ before: expect.stringContaining(`/artifacts/scans/${first}/`), diff: expect.stringContaining('-diff-desktop.jpg') });
  }, 300_000);
});

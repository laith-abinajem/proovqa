// End-to-end regression gate: serve the bug zoo over HTTP, run a real scan (crawler, site checks,
// browser pass, grouping, verdict) and require that every planted bug is caught and no clean
// trap is reported. Needs Postgres (proov_test, see test-db.ts) and Chromium — both in CI.

import { readFileSync, existsSync, mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createScan } from './project.js';
import { runScan } from './scan.js';
import { TEST_DB_URL } from './test-db.js';

const zooDir = fileURLToPath(new URL('../../../bugzoo/p1-small/', import.meta.url));
const expected = JSON.parse(readFileSync(join(zooDir, 'expected.json'), 'utf8')) as {
  plantedBugs: { id: string; ruleId: string }[];
  cleanTraps: { id: string; forbid: { ruleId?: string; text?: string } }[];
};

const db = createDb(TEST_DB_URL);
let server: Server;
let base = '';

beforeAll(async () => {
  // Static server: extensionless paths map to .html (so /about serves about.html).
  server = createServer((req, res) => {
    const path = normalize(decodeURIComponent((req.url ?? '/').split('?')[0]!)).replace(/^(\.\.[/\\])+/, '');
    let file = join(zooDir, path === '/' ? 'index.html' : path);
    if (!extname(file) && existsSync(file + '.html')) file += '.html';
    if (!file.startsWith(zooDir) || !existsSync(file) || file.endsWith('expected.json')) {
      res.writeHead(404, { 'content-type': 'text/html' }).end('<h1>Not found</h1>');
      return;
    }
    res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

describe('bug zoo P1 over HTTP (end to end)', () => {
  it('catches every planted bug and reports no clean trap', async () => {
    const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-zoo-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
    const scanId = await createScan(db, `${base}/`, { maxPages: 5, maxFullPages: 2, envType: 'test' });
    const out = await runScan(scanId, {
      db,
      storage,
      trustTargets: true,
      userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)',
      defaults: { maxPages: 5, maxFullPages: 2 },
    });
    expect(out.error).toBeUndefined();
    expect(out.status).toBe('done');

    const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
    const rules = new Set(findings.filter((f) => f.type !== 'needs-review').map((f) => f.ruleId));
    const missed = expected.plantedBugs.filter((b) => !rules.has(b.ruleId)).map((b) => `${b.id} (${b.ruleId})`);
    expect(missed, 'planted bugs Proov missed').toEqual([]);

    const hitTraps = expected.cleanTraps.filter((t) =>
      findings.some((f) => (!t.forbid.ruleId || f.ruleId === t.forbid.ruleId) && (!t.forbid.text || `${f.title} ${f.actual} ${f.url}`.includes(t.forbid.text))),
    );
    expect(hitTraps.map((t) => t.id), 'clean traps reported as bugs (false positives)').toEqual([]);

    // The clean page is crawled and tested, and nothing is reported on it.
    const pages = await db.select({ url: schema.pages.url }).from(schema.pageResults).innerJoin(schema.pages, eq(schema.pages.id, schema.pageResults.pageId)).where(eq(schema.pageResults.scanId, scanId));
    expect(pages.map((p) => p.url)).toContain(`${base}/about`);
    expect(findings.filter((f) => f.url === `${base}/about`)).toEqual([]);
  }, 240_000);

  it('still saves the scan when storage is down (screenshots are listed as missing)', async () => {
    const down = {
      put: async () => {
        throw new Error('socket hang up');
      },
      get: async () => null,
      check: async () => {
        throw new Error('socket hang up');
      },
      delete: async () => {
        throw new Error('socket hang up');
      },
    };
    const scanId = await createScan(db, `${base}/`, { maxPages: 2, maxFullPages: 1, envType: 'test' });
    const out = await runScan(scanId, { db, storage: down, trustTargets: true, userAgent: 'ProovBot/0.1', defaults: { maxPages: 2, maxFullPages: 1 } });
    expect(out.status).toBe('done');
    expect(out.findingCount).toBeGreaterThan(0);
    const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    expect(JSON.stringify(scan!.coverage)).toContain('could not be saved (storage error: socket hang up)');
  }, 240_000);
});

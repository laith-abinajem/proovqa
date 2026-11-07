// End to end: the Playwright project Proov generates really runs, and its bug tests fail on the
// bugs and pass once they are fixed. A site with a page missing its <title>, an image without
// alt text, a broken image and a total that shows "NaN" to visitors with Saudi settings is
// scanned; the generated project is run with Playwright Test; then the site is "fixed" and the
// project is run again. Needs Postgres (proov_test) and Chromium.

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createDb } from '@proov/db';
import { createStorage } from '@proov/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { playwrightProject } from './playwright-export.js';
import { createScan } from './project.js';
import { buildReportData } from './report-data.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';

const run = promisify(execFile);
const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-pw-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
let server: Server;
let base = '';
let fixed = false;
const dirs: string[] = [];

const doc = (title: string | null, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${title ? `<title>${title}</title>` : ''}<meta name="description" content="Export test"></head><body><nav><a href="/">Home</a> <a href="/about">About</a> <a href="/gallery">Gallery</a></nav><main><h1>${title ?? 'Untitled'}</h1>${body}</main></body></html>`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (s: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(s);
    switch (req.url) {
      case '/':
        // Reads back the price it formatted for the visitor: NaN once the digits are Arabic-Indic.
        return html(
          doc(
            'Home',
            `<p>Welcome</p><p>Total: <span id="total"></span> SAR</p><script>document.getElementById('total').textContent = ${fixed ? '(1234.5).toFixed(2)' : "parseFloat((1234.5).toLocaleString().replace(',', '')).toFixed(2)"};</script>`,
          ),
        );
      case '/about':
        return html(doc(fixed ? 'About' : null, '<p>About us</p>'));
      case '/gallery':
        return html(doc('Gallery', `<img src="/cat.png" ${fixed ? 'alt="A cat"' : ''} width="40" height="40"><img src="${fixed ? '/cat.png' : '/missing.png'}" alt="Dog" width="40" height="40">`));
      case '/cat.png':
        return res.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
      default:
        return res.writeHead(404, { 'content-type': 'text/html' }).end(doc('Not found', ''));
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await freshSite(db, base);
}, 60_000);

afterAll(async () => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  await new Promise<void>((r) => server.close(() => r()));
});

/** Run the project with Playwright Test; returns each test's title and outcome. */
async function playwright(dir: string): Promise<Record<string, string>> {
  const cli = join(pkg, 'node_modules/@playwright/test/cli.js');
  const out = await run(process.execPath, [cli, 'test', '--config', join(dir, 'playwright.config.ts'), '--reporter=json'], { cwd: dir, env: { ...process.env, BASE_URL: base }, maxBuffer: 20_000_000 }).catch(
    (e: { stdout?: string }) => ({ stdout: e.stdout ?? '' }),
  );
  const report = JSON.parse(out.stdout) as { suites: Suite[] };
  type Suite = { suites?: Suite[]; specs?: { title: string; tests: { status: string }[] }[] };
  const result: Record<string, string> = {};
  const walk = (s: Suite) => {
    for (const spec of s.specs ?? []) result[spec.title] = spec.tests[0]?.status ?? 'none';
    for (const c of s.suites ?? []) walk(c);
  };
  report.suites.forEach(walk);
  return result;
}

describe('Playwright project download (end to end)', () => {
  it('runs: page tests pass, bug tests fail on the bugs and pass once they are fixed', async () => {
    fixed = false;
    const scanId = await createScan(db, `${base}/`, { maxPages: 5, maxFullPages: 3, envType: 'production' });
    const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 5, maxFullPages: 3 } });
    expect(out.status).toBe('done');
    const data = (await buildReportData(db, scanId, { assetSrc: (k) => k }))!;
    // A journey recorded in Proov becomes a test too.
    const flow = {
      name: 'See the gallery',
      startUrl: `${base}/`,
      steps: [
        { kind: 'click' as const, target: { role: 'link', name: 'Gallery', css: 'nav > a:nth-of-type(3)' } },
        { kind: 'expect-text' as const, text: 'Gallery' },
        { kind: 'expect-url' as const, contains: '/gallery' },
      ],
    };
    const files = playwrightProject(data, scanId, `${base}/`, [flow]);
    expect(Object.keys(files).sort()).toEqual(['.gitignore', 'README.md', 'package.json', 'playwright.config.ts', 'tests/bugs.spec.ts', 'tests/flows.spec.ts', 'tests/pages.spec.ts']);
    expect(files['tests/flows.spec.ts']).toContain(`page.getByRole("link", { name: "Gallery", exact: true }).click()`);
    const dir = mkdtempSync(join(pkg, '.pw-export-'));
    dirs.push(dir);
    for (const [name, body] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), body);
    }

    const before = await playwright(dir);
    // Paths, not full addresses: BASE_URL can point the project at a local or staging copy.
    expect(before['/ loads without a script error']).toBe('expected');
    expect(before['/about loads without a script error']).toBe('expected');
    expect(before['See the gallery']).toBe('expected');
    expect(Object.keys(before).filter((t) => t.endsWith('loads without a script error') && t.includes(base))).toEqual([]);
    expect(files['tests/bugs.spec.ts']).toContain(`expect(failed).not.toContain("/missing.png")`);
    const bug = (part: string) => Object.entries(before).find(([t]) => t.includes(part))?.[1];
    expect(bug('Page has no <title> — /about')).toBe('unexpected');
    expect(bug('— /gallery')).toBe('unexpected');
    expect(Object.keys(before).filter((t) => t.includes('— /gallery')).length).toBeGreaterThanOrEqual(2); // alt text + broken image
    // Checked as a visitor with Saudi settings, in a context of its own.
    expect(files['tests/bugs.spec.ts']).toContain(`locale: "ar-SA", timezoneId: "Asia/Riyadh"`);
    expect(bug('Shows "NaN" to visitors with Saudi Arabic settings — /')).toBe('unexpected');

    fixed = true;
    const after = await playwright(dir);
    expect(Object.entries(after).filter(([, s]) => s === 'unexpected')).toEqual([]);
  }, 400_000);
});

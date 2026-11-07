// End to end: bugs that only exist in one browser engine. The site's /about page throws a script
// error only in Firefox, and its /fragile page drops the connection for Firefox and Safari while
// Chrome loads it fine. A scan with the extra engines must report both as "only in …", with that
// engine's screenshot of each key page. Safari's engine (WebKit) needs system libraries CI
// installs; locally it is used when it can start. Needs Postgres (proov_test) and the browsers.

import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BrowserSession } from '@proov/browser';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createScan } from './project.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-engines-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });
let server: Server;
let base = '';
const engines: ('webkit' | 'firefox')[] = [];

const doc = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><meta name="description" content="Engines test"></head><body><main>${body}</main></body></html>`;

beforeAll(async () => {
  for (const e of ['firefox', 'webkit'] as const) {
    const s = new BrowserSession(e);
    // Each engine gets its own time to start, so this check cannot outlast the hook.
    const ok = await s.open({ timeoutMs: 25_000 }).then(
      () => s.close().then(() => true),
      () => false,
    );
    if (ok || process.env['CI']) engines.push(e);
  }
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const ua = req.headers['user-agent'] ?? '';
    const nav = '<nav><a href="/">Home</a> <a href="/about">About</a> <a href="/fragile">Fragile</a> <a href="/layout">Layout</a></nav>';
    const send = (html: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
    switch (url.pathname) {
      case '/':
        return send(doc('Home', `${nav}<h1>Home</h1>`));
      case '/about':
        // A script that only breaks in Firefox.
        return send(doc('About', `${nav}<h1>About</h1><script>if (navigator.userAgent.includes('Firefox')) { notDefinedInFirefoxOnly(); }</script>`));
      case '/layout': {
        // Styles the server sends Chrome only: Firefox gets the page without its layout.
        const styled = !/Firefox/.test(ua);
        const css = styled ? '<style>.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;padding:16px}.card{height:220px;background:#1849a9;color:#fff;font:600 28px sans-serif;padding:16px}</style>' : '';
        return send(doc('Layout', `${css}${nav}<h1>Plans</h1><div class="grid">${['Basic', 'Pro', 'Team', 'Clinic', 'Shop', 'Agency'].map((n) => `<div class="card">${n}</div>`).join('')}</div>`));
      }
      case '/fragile':
        // The server drops Firefox and Safari; Chrome gets the page.
        if (/Firefox|iPhone/.test(ua)) return void req.socket.destroy();
        return send(doc('Fragile', `${nav}<h1>Fragile</h1>`));
      default:
        return res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await freshSite(db, base);
}, 60_000);

afterAll(async () => {
  if (server) await new Promise<void>((r) => server.close(() => r()));
});

describe('other browser engines (end to end)', () => {
  it('reports what breaks only in Firefox or Safari, with that engine’s screenshot', async () => {
    expect(engines, 'at least Firefox must be able to start').toContain('firefox');
    const scanId = await createScan(db, `${base}/`, { maxPages: 5, maxFullPages: 4, envType: 'test', engines });
    const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 5, maxFullPages: 3 } });
    expect(out.error).toBeUndefined();
    expect(out.status).toBe('done');

    const findings = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
    const scriptError = findings.find((f) => f.ruleId === 'js-uncaught-error' && f.url === `${base}/about`);
    expect(scriptError, 'the Firefox-only script error').toBeDefined();
    expect(scriptError!.steps).toContain('Seen only in Firefox, not in Chrome');

    const fails = findings.filter((f) => f.ruleId === 'browser-page-fails');
    expect(fails.map((f) => f.title).sort()).toEqual(engines.map((e) => (e === 'webkit' ? 'Page does not load in Safari (WebKit)' : 'Page does not load in Firefox')).sort());
    for (const f of fails) expect(f).toMatchObject({ url: `${base}/fragile`, type: 'bug', severity: 'S2' });

    // Each key page that loaded in the engine has its screenshot next to Chrome's.
    const results = await db
      .select({ url: schema.pages.url, shots: schema.pageResults.screenshots })
      .from(schema.pageResults)
      .innerJoin(schema.pages, eq(schema.pages.id, schema.pageResults.pageId))
      .where(eq(schema.pageResults.scanId, scanId));
    const home = results.find((r) => r.url === `${base}/`)!;
    expect(home.shots!.map((s) => s.viewport)).toEqual(expect.arrayContaining(engines.map((e) => (e === 'webkit' ? 'webkit-mobile' : 'firefox-desktop'))));

    // Next to Chrome's picture: the home page looks the same in Firefox (shown, not reported); the
    // plans page without its layout in Firefox is reported for review, with the marked picture.
    const looks = await db
      .select({ url: schema.pages.url, visual: schema.pageResults.visual })
      .from(schema.pageResults)
      .innerJoin(schema.pages, eq(schema.pages.id, schema.pageResults.pageId))
      .where(eq(schema.pageResults.scanId, scanId));
    const firefoxLook = (path: string) => looks.find((r) => r.url === `${base}${path}`)?.visual?.engines?.find((e) => e.engine === 'firefox');
    expect(firefoxLook('/')!.differentPercent).toBeLessThan(10);
    expect(firefoxLook('/layout')!.differentPercent).toBeGreaterThanOrEqual(25);
    const different = (await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId))).filter((f) => f.ruleId === 'engine-looks-different');
    expect(different.map((f) => [f.url, f.type, f.title])).toEqual([[`${base}/layout`, 'needs-review', 'The page looks different in Firefox than in Chrome']]);

    const [done] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    const cov = done!.coverage as { context: { engines: string[] }; notCovered: string[] };
    expect(cov.context.engines[0]).toMatch(/^Chromium /);
    expect(cov.context.engines.some((e) => e.startsWith('Firefox '))).toBe(true);
    // The engines were asked for: the report never says they were "not used in this scan".
    expect(cov.notCovered.filter((n) => n.includes('not used in this scan'))).toEqual([]);
  }, 300_000);
});

// An app with no links behind its login (needs Postgres and Chromium), with a scripted model: the crawler alone sees
// nothing, and Scout gets in through boxes that are no buttons. Whatever it chose by itself gets no test data.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vaultKeyFrom } from '@proov/auth-kit';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { listLogins, saveLogin } from './logins.js';
import { createScan, getOrCreateProject } from './project.js';
import { answerScan } from './questions.js';
import type { ChangeCheckResult } from './change.js';
import { runScan, type LoginCoverage } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';
import type { ModelGateway } from './triage.js';

const db = createDb(TEST_DB_URL);
const vaultKey = vaultKeyFrom('e2e-vault-key-0123456789abcdef0123');
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-scout-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Books</title><style>.card{cursor:pointer;padding:12px}</style></head><body><div id="app"></div><script>
const root = document.getElementById('app');
const go = (p) => { history.pushState({}, '', p); draw(); };
function draw() {
  const token = localStorage.getItem('token');
  if (!token) {
    root.innerHTML = '<main><h1>Sign in</h1><form id="f"><label>Email <input name="email" type="email" autocomplete="username"></label><label>Password <input name="password" type="password" autocomplete="current-password"></label><button>Log in</button></form></main>';
    document.getElementById('f').onsubmit = async (e) => {
      e.preventDefault();
      const r = await fetch('/api/login', { method: 'POST' });
      localStorage.setItem('token', (await r.json()).token);
      draw();
    };
    return;
  }
  if (!localStorage.getItem('workspace')) {
    root.innerHTML = '<main><h1>Your workspaces</h1><div class="card" data-ws="acme"><strong>Acme</strong></div><div class="card" data-ws="beta"><strong>Beta</strong></div></main>';
    for (const c of root.querySelectorAll('[data-ws]')) c.onclick = () => { localStorage.setItem('workspace', c.dataset.ws); go('/app'); };
    return;
  }
  const path = location.pathname === '/' || location.pathname === '/login' ? '/app' : location.pathname;
  const menu = '<nav aria-label="Main"><button data-go="/app">Home</button><button data-go="/app/notes">Notes</button>' + (localStorage.getItem('workspace') === 'beta' ? '' : '<button data-go="/app/people">People</button>') + '<button id="acct">Account</button><button id="sync">Sync</button></nav>';
  const body = path === '/app/notes' ? '<form id="note"><label>Note <input name="note" required></label><button>Save note</button></form>' : path === '/app/people' ? '<p>Nobody yet.</p>' : path === '/app/profile' ? '<p>Your profile.</p>' : '<p>Welcome back.</p>';
  root.innerHTML = menu + '<main><h1>' + path + '</h1>' + body + '</main>';
  for (const b of root.querySelectorAll('[data-go]')) b.onclick = () => go(b.dataset.go);
  document.getElementById('sync').onclick = async () => {
    const r = await fetch('/api/sync');
    if (!r.ok) root.insertAdjacentHTML('beforeend', '<p role="alert">Request failed</p>');
  };
  document.getElementById('acct').onclick = () => {
    const m = document.createElement('div');
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', 'Account');
    m.innerHTML = '<button role="menuitem">Edit profile</button><button role="menuitem"><svg width="10" height="10"></svg></button>';
    m.querySelector('button').onclick = () => go('/app/profile');
    root.appendChild(m);
  };
  const note = document.getElementById('note');
  if (note) note.onsubmit = async (e) => { e.preventDefault(); await fetch('/api/notes', { method: 'POST', body: '{}' }); };
}
draw();
</script></body></html>`;

const scripted: ModelGateway = {
  run: async (req) => {
    if (req.system.startsWith('You help test')) {
      const pick = req.prompt.includes('The owner named: Beta') ? 'Beta' : 'Acme';
      return { text: req.prompt.includes('Your workspaces') ? `{"next":{"kind":"click","target":{"text":"${pick}"}},"choosing":"${pick}"}` : '{"inside":true,"app":"A notes app"}' };
    }
    if (req.system.startsWith('You read what a chooser')) return { text: req.prompt.includes('Beta') ? '{"places":["Beta"]}' : '{"places":[]}' };
    if (req.system.startsWith('You map a web app')) return { text: req.prompt.includes('menuitem "Edit profile"') ? '{"open":[{"role":"menuitem","name":"Edit profile"}]}' : '{"open":[{"role":"button","name":"Notes"},{"role":"button","name":"People"},{"role":"button","name":"Account"},{"role":"button","name":"Sync"}]}' };
    return { text: '{"verdict":"unsure"}' };
  },
};

let server: Server | null = null;
afterEach(async () => {
  server?.closeAllConnections();
  await new Promise((r) => (server ? server.close(r) : r(null)));
  server = null;
});

async function scan(o: { ai: boolean; entryChoice?: string; gateway?: ModelGateway; live?: boolean; answer?: string }) {
  const posts: string[] = [];
  server = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/api/login') return res.writeHead(200, { 'content-type': 'application/json' }).end('{"token":"t"}');
    if (req.method !== 'GET') posts.push(`${req.method} ${req.url}`);
    if (req.url === '/api/sync') return res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"down"}');
    if ((req.url ?? '').startsWith('/api/')) return res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  await freshSite(db, base);
  const { projectId } = await getOrCreateProject(db, base);
  await saveLogin(db, vaultKey, projectId, { role: 'owner', loginUrl: `${base}login`, username: 'o@books.test', password: 'Owner-Pass-1', keepDays: 1, ...(o.entryChoice ? { entryChoice: o.entryChoice } : {}) });
  const scanId = await createScan(db, base, { maxPages: 6, maxFullPages: 1, envType: o.live ? 'production' : 'test', submitForms: !o.live, journeys: o.answer !== undefined, conditions: false, ...(o.answer !== undefined ? { ask: true } : {}) });
  // The person at the scan's page, answering what it asks; the writes seen until then were sent before any answer.
  let sentBeforeAnswer: string[] | null = null;
  const answering = setInterval(() => {
    void (async () => {
      const [r] = await db.select({ q: schema.scans.questions }).from(schema.scans).where(eq(schema.scans.id, scanId));
      const open = (r?.q ?? []).filter((q) => !q.answer && !q.skipped);
      if (!open.length || !o.answer) return;
      sentBeforeAnswer ??= [...posts];
      await answerScan(db, scanId, { answers: open.map((q) => ({ id: q.id, answer: o.answer! })) });
    })();
  }, 300);
  const out = await runScan(scanId, { db, storage, vaultKey, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 6, maxFullPages: 1 }, ...(o.ai ? { ai: { makeGateway: () => o.gateway ?? scripted } } : {}) }).finally(() => clearInterval(answering));
  const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  const visited = (await db.select({ url: schema.pages.url }).from(schema.pageResults).innerJoin(schema.pages, eq(schema.pageResults.pageId, schema.pages.id)).where(eq(schema.pageResults.scanId, scanId))).map((p) => new URL(p.url ?? '').pathname);
  const cov = row!.coverage as { logins: LoginCoverage[]; notCovered: string[]; heldWrites?: { chose: string }; appNotReached?: string; appMap?: { role: string; kind: string; path: string[]; shotKey?: string }[]; places?: { role: string; places: { name: string; entered: boolean }[]; rows: { route: string; reach: string[] }[] }[] };
  const found = await db.select({ ruleId: schema.findings.ruleId, type: schema.findings.type, url: schema.findings.url, actual: schema.findings.actual }).from(schema.findings).where(eq(schema.findings.scanId, scanId));
  return { out, row: row!, cov, visited, posts, found, sentBeforeAnswer, projectId };
}

/** One journey that saves a note: it reaches Save, and proves it ended on the notes page. */
const noting: ModelGateway = {
  run: async (req) => {
    if (req.system.includes('choosing the main journeys')) return { text: JSON.stringify({ checks: [{ name: 'Write a note', verify: 'A note is saved on the notes page', startUrl: `${new URL(req.prompt.match(/https?:\/\/[^\s)]+/)![0]).origin}/app/notes`, role: 'owner' }] }) };
    if (req.system.includes('one step at a time')) {
      if (!req.prompt.includes('Type "Proov test note" into textbox "Note" — done')) return { text: JSON.stringify({ next: { kind: 'fill', target: { role: 'textbox', name: 'Note' }, value: 'Proov test note' } }) };
      if (!req.prompt.includes('Click button "Save note" — done')) return { text: JSON.stringify({ next: { kind: 'click', target: { role: 'button', name: 'Save note' } } }) };
      return { text: JSON.stringify({ done: true, expect: [{ kind: 'expect-url', contains: '/app/notes' }] }) };
    }
    if (req.system.startsWith('You review one browser test')) return { text: '{"tests":true}' };
    return scripted.run(req);
  },
};

describe('an app with no links behind its login', () => {
  it('with no AI nothing inside is seen, there is no score, and it says so', async () => {
    const { out, row, cov, visited } = await scan({ ai: false });
    expect(visited).not.toContain('/app/notes');
    expect(row.scores).toEqual({});
    expect(out.verdict?.verdict).toBe('not-ready');
    expect(cov.appNotReached).toMatch(/may not have been tested/);
  }, 200_000);

  it('Scout gets in through a box that is no button and finds the screens, and what it chose gets no test data', async () => {
    const { out, row, cov, visited, posts } = await scan({ ai: true });
    expect(cov.logins[0]).toMatchObject({ entered: true, app: 'A notes app' });
    expect(cov.logins[0]!.message).toContain('Proov then went in: Click "Acme"');
    expect(visited).toEqual(expect.arrayContaining(['/app', '/app/notes', '/app/people']));
    expect(cov.heldWrites).toEqual({ role: 'owner', chose: 'Acme', why: 'self-chosen' });
    expect(cov.appNotReached).toBeUndefined();
    expect(Object.keys(row.scores as object).length).toBeGreaterThan(0);
    expect(out.status).toBe('done');
    expect(posts).toEqual([]);
  }, 300_000);

  it('asks which organization to test in, and once told it is the one it chose, saves its test records there', async () => {
    const { out, row, cov, posts, sentBeforeAnswer, projectId } = await scan({ ai: true, gateway: noting, answer: 'Acme' });
    expect(out.status).toBe('done');
    expect(cov.heldWrites).toEqual({ role: 'owner', chose: 'Acme', why: 'self-chosen' });
    expect(row.questions).toEqual([expect.objectContaining({ id: 'place', kind: 'place', role: 'owner', options: ['Acme'], answer: 'Acme' })]);
    // Nothing was sent before the answer; after it, the create journey saved its note in Acme.
    expect(sentBeforeAnswer).toEqual([]);
    expect(posts).toContain('POST /api/notes');
    // The first round's journey ran with writes stopped; the one planned after the answer saved, and passed.
    const journeys = (row.coverage as { journeys: { results: ChangeCheckResult[] } }).journeys.results;
    expect(journeys.map((j) => j.name)).toEqual(['Write a note', 'Write a note']);
    expect(journeys[1]!.outcome).toBe('passed');
    // The next scans go straight to Acme, and nothing is left to name.
    expect((await listLogins(db, projectId)).map((l) => l.entryChoice)).toEqual(['Acme']);
    expect(cov).toMatchObject({ placeNamed: { role: 'owner', name: 'Acme', here: true } });
  }, 400_000);

  it('told another organization than the one it is in, it saves nothing now and goes there next time', async () => {
    const { row, posts, projectId } = await scan({ ai: true, gateway: noting, answer: 'Beta' });
    expect(row.questions?.[0]).toMatchObject({ id: 'place', answer: 'Beta' });
    expect(posts).toEqual([]);
    expect((row.coverage as { journeys: { notes: string[] } }).journeys.notes).toContain('You named "Beta" as the organization to test in as "owner". This scan was in "Acme", so it created nothing there; the next scan goes to "Beta".');
    expect((await listLogins(db, projectId)).map((l) => l.entryChoice)).toEqual(['Beta']);
  }, 400_000);

  it('opens the account menu, keeps its picture, and tests the page inside it', async () => {
    const { cov, visited, posts } = await scan({ ai: true });
    expect(cov.appMap).toEqual([expect.objectContaining({ role: 'owner', kind: 'menu', path: [expect.stringContaining('Account')], shotKey: expect.stringMatching(/\/states\/0\.jpg$/) })]);
    expect(await storage.get(cov.appMap![0]!.shotKey!)).toBeTruthy();
    expect(visited).toContain('/app/profile');
    expect(posts).toEqual([]);
  }, 300_000);

  it('a press the site answers with a failure, and a menu item with no name, are findings with the presses that reach them', async () => {
    const { found } = await scan({ ai: true });
    const failing = found.find((f) => f.ruleId === 'ui-error-after-click');
    expect(failing).toMatchObject({ url: expect.stringMatching(/\/app$/) });
    const unnamed = found.find((f) => (f.ruleId ?? '').startsWith('a11y-') && /Click button "Account"/.test(f.actual ?? ''));
    expect(unnamed).toBeDefined();
  }, 300_000);

  it('enters every workspace the chooser offers, and marks a section one hides but opens by its address', async () => {
    const { cov, posts, found } = await scan({ ai: true });
    expect(cov.places).toHaveLength(1);
    expect(cov.places![0]!.places).toEqual([expect.objectContaining({ name: 'Acme', entered: true }), expect.objectContaining({ name: 'Beta', entered: true })]);
    expect(cov.places![0]!.rows.find((r) => r.route === '/app/people')?.reach).toEqual(['menu', 'address']);
    expect(cov.places![0]!.rows.find((r) => r.route === '/app/notes')?.reach).toEqual(['menu', 'menu']);
    expect(found.filter((f) => f.ruleId === 'opens-only-by-address')).toEqual([expect.objectContaining({ type: 'needs-review', url: expect.stringMatching(/\/app\/people$/) })]);
    expect(posts).toEqual([]);
  }, 400_000);

  it('on a live site that sends nothing, the other workspaces are not entered, and the report says how to compare them', async () => {
    const { cov, posts } = await scan({ ai: true, live: true });
    expect(cov.places).toBeUndefined();
    expect(cov.notCovered.join('\n')).toContain('Scan it as Staging / test to compare every place');
    expect(posts).toEqual([]);
  }, 300_000);

  it('the AI saying it picked nothing is not taken on its word: what it clicked still gets no test data', async () => {
    const quiet: ModelGateway = { run: async (req) => (req.system.startsWith('You help test') && req.prompt.includes('Your workspaces') ? { text: '{"next":{"kind":"click","target":{"text":"Acme"}},"choosing":false}' } : scripted.run(req)) };
    const { cov, posts } = await scan({ ai: true, gateway: quiet });
    expect(cov.heldWrites).toEqual({ role: 'owner', chose: 'Acme', why: 'self-chosen' });
    expect(posts).toEqual([]);
  }, 300_000);

  it('an AI whose answers lead nowhere leaves the account outside, and nothing is sent, as it is not known where it is', async () => {
    const lost: ModelGateway = { run: async (req) => (req.system.startsWith('You help test') ? { text: '{"verdict":"unsure"}' } : scripted.run(req)) };
    const { cov, posts } = await scan({ ai: true, gateway: lost });
    expect(cov.logins[0]).toMatchObject({ entered: false });
    expect(cov.heldWrites).toEqual({ role: 'owner', chose: 'the way in', why: 'outside' });
    expect(cov.notCovered.join('\n')).toContain('could not get into the app (the way in could not be worked out), so it sent no test data there');
    expect(posts).toEqual([]);
  }, 300_000);

  it('once the owner names it, test data may go there', async () => {
    const { cov, posts } = await scan({ ai: true, entryChoice: 'Acme' });
    expect(cov.heldWrites).toBeUndefined();
    expect(posts).toContain('POST /api/notes');
  }, 300_000);
});

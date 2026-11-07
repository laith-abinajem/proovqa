// A check worked out in a real browser with a scripted model: a value kept through a save, a test
// too weak to count, and a page plainly broken.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { BrowserSession } from '@proov/browser';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runChecks } from './checks-run.js';
import type { ModelGateway } from './triage.js';

const PHONE = '+966 50 000 0012';
let server: Server;
let base = '';
let keepsPhone = true;
const session = new BrowserSession();
const page = (body: string) => `<!doctype html><html lang="en"><title>Contacts</title><body>${body}</body></html>`;

beforeAll(async () => {
  server = createServer((req, res) => {
    const html = (body: string, status = 200) => res.writeHead(status, { 'content-type': 'text/html' }).end(page(body));
    if (req.method === 'POST') {
      req.resume();
      if (req.url === '/form-again') return req.on('end', () => html(`<form method="post"><label>Phone <input name="phone" value="${PHONE}"></label><button>Save contact</button></form>`));
      return req.on('end', () => html(`<h1>proov-test Sara</h1><p>Phone: ${keepsPhone ? PHONE : ''}</p>`));
    }
    if (req.url === '/form-again') return html(`<form method="post" action="/form-again"><label>Phone <input name="phone" value="${PHONE}"></label><button>Save contact</button></form>`);
    if (req.url === '/save-does-nothing') return html(`<form onsubmit="return false"><label>Phone <input name="phone" value="${PHONE}"></label><button>Save contact</button></form>`);
    if (req.url === '/contacts/1/edit') return html(`<form method="post"><label>Name <input name="name" value="Sara"></label><label>Phone <input name="phone" value="${PHONE}"></label><button>Save contact</button></form>`);
    if (req.url === '/broken') return html('<h1>Board</h1><a href="/t/1">undefined</a>');
    if (req.url === '/crash') return html('<h1>Something went wrong</h1>', 500);
    if (req.url === '/lantern') return html('<h1>Lantern</h1><p>120.00 SAR</p>');
    return html('<h1>Home</h1>');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await session.open();
}, 120_000);

afterAll(async () => {
  await session.close();
  await new Promise((r) => server.close(r));
});

/** Answers each kind of call in turn: the tester, the review of a pass, the review of a failure. */
function scripted(o: { next: unknown[]; pass?: unknown[]; failure?: unknown[] }): ModelGateway & { heard: string[] } {
  const heard: string[] = [];
  const queues = { next: [...o.next], pass: [...(o.pass ?? [{ tests: true }])], failure: [...(o.failure ?? [{ real: true }])] };
  return {
    heard,
    run: async (req) => {
      heard.push(req.prompt);
      const queue = req.system.startsWith('You review one browser test') ? queues.pass : req.system.startsWith('You review one test that failed') ? queues.failure : queues.next;
      return { text: JSON.stringify(queue.length > 1 ? queue.shift() : queue[0]) };
    },
  };
}

const run = (gateway: ModelGateway, startPath: string) =>
  runChecks({
    gateway,
    checks: [{ name: 'The check', verify: 'It does what it promised', startUrl: `${base}${startPath}` }],
    newContext: () => session.newContext({ allowPrivate: true }),
    allowWrites: true,
    origin: base,
    saveShot: async () => null,
  });

const KEEPS = [
  { next: { kind: 'remember', target: { role: 'textbox', name: 'Phone' } } },
  { next: { kind: 'fill', target: { role: 'textbox', name: 'Name' }, value: 'proov-test Sara' } },
  { next: { kind: 'click', target: { role: 'button', name: 'Save contact' } } },
  { check: { kind: 'expect-remembered' } },
  { done: true, expect: [] },
];

describe('running a check (end to end)', () => {
  it('a value kept through a save is proved, and the value appears in no step', async () => {
    keepsPhone = true;
    const [r] = await run(scripted({ next: KEEPS }), '/contacts/1/edit');
    expect(r!.result.outcome).toBe('passed');
    expect(r!.result.steps.join(' ')).toContain('Remember the value of textbox "Phone"');
    expect(JSON.stringify(r!.result)).not.toContain('000 0012');
  }, 120_000);

  it('a value lost in a save fails, with the page showing only its label, and the reason does not hold it', async () => {
    keepsPhone = false;
    const [r] = await run(scripted({ next: KEEPS }), '/contacts/1/edit');
    expect(r!.result.outcome).toBe('failed');
    expect(r!.result.reason).toBe('The value read before the action is no longer shown on the page.');
    expect(JSON.stringify(r!.result)).not.toContain('000 0012');
  }, 120_000);

  const SAVES = [{ next: { kind: 'remember', target: { role: 'textbox', name: 'Phone' } } }, { next: { kind: 'click', target: { role: 'button', name: 'Save contact' } } }, { check: { kind: 'expect-remembered' } }, { done: true, expect: [] }];

  it('a save that did nothing proves nothing, though the field still holds the value', async () => {
    const [r] = await run(scripted({ next: SAVES }), '/save-does-nothing');
    expect(r!.result.outcome).toBe('failed');
    expect(r!.result.reason).toBe('The value read before the action is no longer shown on the page.');
  }, 120_000);

  it('a page loaded since may hold the value in a field', async () => {
    const [r] = await run(scripted({ next: SAVES }), '/form-again');
    expect(r!.result.outcome).toBe('passed');
  }, 120_000);

  it('a label is refused as a proof, so the tester cannot pass with one', async () => {
    keepsPhone = false;
    const gateway = scripted({ next: [{ check: { kind: 'expect-text', text: 'Phone:' } }, { check: { kind: 'expect-text', text: 'Phone:' } }] });
    const [r] = await run(gateway, '/contacts/1/edit');
    expect(r!.result.outcome).toBe('not-verified');
    expect(r!.result.reason).toMatch(/is a label, which proves nothing/);
  }, 120_000);

  it('a test too weak to count gets one more try, told why', async () => {
    const gateway = scripted({
      next: [{ check: { kind: 'expect-text', text: 'Home' } }, { done: true, expect: [] }, { check: { kind: 'expect-text', text: 'Home' } }, { done: true, expect: [] }],
      pass: [{ tests: false, why: 'It never searched.' }, { tests: true }],
    });
    const [r] = await run(gateway, '/');
    expect(r!.result.outcome).toBe('passed');
    expect(r!.result.reason).toBeUndefined();
    expect(gateway.heard.some((p) => p.includes('a review turned down your last test of this check: It never searched.'))).toBe(true);
  }, 120_000);

  it('a second try that writes no steps leaves what the first one said', async () => {
    const gateway = scripted({ next: [{ check: { kind: 'expect-text', text: 'Home' } }, { done: true, expect: [] }, { cannot: 'no way' }], pass: [{ tests: false, why: 'It never searched.' }] });
    const [r] = await run(gateway, '/');
    expect(r!.result.outcome).toBe('not-verified');
    expect(r!.result.reason).toMatch(/do not test what was promised: It never searched\./);
    expect(r!.result.steps.length).toBeGreaterThan(0);
  }, 120_000);

  it('a pass nobody could look at again is not called working, and spends no second try', async () => {
    const gateway = scripted({ next: [{ check: { kind: 'expect-text', text: 'Home' } }, { done: true, expect: [] }], pass: [{}] });
    const [r] = await run(gateway, '/');
    expect(r!.result).toMatchObject({ outcome: 'not-verified', reason: 'It ran to the end, but the second look at its steps was not available.' });
    expect(r!.result.steps.length).toBeGreaterThan(0);
    expect(gateway.heard.filter((p) => p.includes('a review turned down'))).toEqual([]);
  }, 120_000);

  it('a browser lost halfway keeps what the finished checks proved', async () => {
    const gateway = scripted({ next: [{ check: { kind: 'expect-text', text: 'Home' } }, { done: true, expect: [] }] });
    let lost = false;
    const runs = await runChecks({
      gateway,
      checks: [
        { name: 'First', verify: 'It works', startUrl: `${base}/` },
        { name: 'Second', verify: 'It works', startUrl: `${base}/` },
      ],
      newContext: async () => {
        if (lost) throw new Error('the scan was stopped');
        return session.newContext({ allowPrivate: true });
      },
      allowWrites: true,
      origin: base,
      saveShot: async () => null,
      onCheck: async (i) => {
        lost = i === 1;
      },
    });
    expect(runs.map((r) => r.result.outcome)).toEqual(['passed', 'not-verified']);
    expect(runs[1]!.result.reason).toBe('It could not be finished: the scan was stopped');
  }, 120_000);

  it('a page plainly broken fails once a review agrees, and only then', async () => {
    const broken = { next: [{ broken: 'Every task link reads undefined.' }] };
    const [real] = await run(scripted(broken), '/broken');
    expect(real!.result).toMatchObject({ outcome: 'failed', reason: 'Every task link reads undefined.' });
    expect(real!.failure!.message).toBe('Every task link reads undefined.');
    const [doubted] = await run(scripted({ ...broken, failure: [{ real: false, why: 'The list is empty by design.' }] }), '/broken');
    expect(doubted!.result).toMatchObject({ outcome: 'not-verified', reason: 'It looked broken, but the page may be right: The list is empty by design.' });
    expect(doubted!.failure).toBeUndefined();
  }, 120_000);

  it('a missing text says when the page itself failed, or what amount it shows', async () => {
    const crash = await run(scripted({ next: [{ done: true, expect: [{ kind: 'expect-text', text: 'Search products' }] }] }), '/crash');
    expect(crash[0]!.result.reason).toBe('"Search products" is not shown on the page. The page answered 500.');
    const price = await run(scripted({ next: [{ done: true, expect: [{ kind: 'expect-text', text: '96.00 SAR' }] }] }), '/lantern');
    expect(price[0]!.result.reason).toBe('"96.00 SAR" is not shown on the page. It shows 120.00 SAR.');
  }, 120_000);
});

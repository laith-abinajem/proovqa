// Times shown in the wrong time zone: the judgement on its own, then pages in a real browser — one
// that prints UTC, one that prints the visitor's time, one that prints the time it states, and one
// whose API gives times in UTC only.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserSession } from './session.js';
import { apiStamps, checkTimeZone, clockOf, judgeTimes, type Stamp } from './time-zone.js';

const page = (iso: string, near: string): Stamp => ({ iso, near, from: 'page', where: 'li[data-starts]' });

describe('judging the times a page shows', () => {
  it('reads a timestamp as UTC, as a visitor in Riyadh, and as it states', () => {
    const iso = '2026-11-02T09:00:00+03:00';
    expect([clockOf(iso, 'UTC'), clockOf(iso, 'Asia/Riyadh'), clockOf(iso, 'stated'), clockOf(iso, 'Asia/Dubai')]).toEqual(['06:00', '09:00', '09:00', '10:00']);
    expect(clockOf('2026-11-02T06:00:00Z', 'Asia/Riyadh')).toBe('09:00');
    expect(clockOf('no time here', 'UTC')).toBeNull();
  });

  it('the UTC clock next to its timestamp is UTC shown; the visitor’s or the stated time is fine', () => {
    const iso = '2026-11-02T09:00:00+03:00';
    expect(judgeTimes([page(iso, 'Mona Haddad — 06:00')], '', 'Asia/Riyadh').utc).toHaveLength(1);
    expect(judgeTimes([page(iso, 'Mona Haddad — 09:00')], '', 'Asia/Riyadh')).toEqual({ utc: [], checked: 1 });
    expect(judgeTimes([page(iso, 'Mona Haddad — 9:00 AM')], '', 'Asia/Riyadh').utc).toEqual([]);
    // 6:00 PM is another time, not the UTC 06:00.
    expect(judgeTimes([page(iso, 'Mona Haddad — 6:00 PM')], '', 'Asia/Riyadh')).toEqual({ utc: [], checked: 0 });
    // The 12-hour UTC reading counts too.
    expect(judgeTimes([page(iso, 'Mona Haddad — 6:00 am')], '', 'Asia/Riyadh').utc).toHaveLength(1);
    // A date stored as midnight UTC, and a time with no shown clock next to it: nothing to judge.
    expect(judgeTimes([page('2026-11-02T00:00:00Z', 'Nov 2')], '', 'Asia/Riyadh').checked).toBe(0);
    expect(judgeTimes([page(iso, 'Mona Haddad')], '', 'Asia/Riyadh').checked).toBe(0);
  });

  it('collects timestamps from an API answer, at any depth, and ignores long texts that only contain one', () => {
    const into: Stamp[] = [];
    apiStamps({ data: [{ starts_at: '2026-11-02T06:00:00Z', note: 'moved from 2026-11-01T06:00:00Z by the clinic, call the patient before' }, { starts_at: '2026-11-02T08:30:00.000Z' }] }, '/api/appointments', into);
    expect(into.map((s) => s.iso)).toEqual(['2026-11-02T06:00:00Z', '2026-11-02T08:30:00.000Z']);
  });
});

const doc = (body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body>${body}</body></html>`;
const list = (render: string) =>
  doc(
    `<ul><li data-starts="2026-11-02T09:00:00+03:00">Mona Haddad — <time></time></li><li data-starts="2026-11-02T11:30:00+03:00">Omar Khalil — <time></time></li></ul><script>for (const li of document.querySelectorAll('li')) { const d = new Date(li.dataset.starts); li.querySelector('time').textContent = ${render}; }</script>`,
  );
const PAGES: Record<string, string> = {
  '/utc': list('d.toISOString().slice(11, 16)'),
  '/visitor': list("d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })"),
  '/stated': doc('<ul><li data-starts="2026-11-02T09:00:00+03:00">Mona Haddad — 09:00</li></ul>'),
  '/api-utc': doc(
    `<ul id="l"></ul><script>fetch('/api/visits').then((r) => r.json()).then((rows) => { for (const r of rows) document.getElementById('l').insertAdjacentHTML('beforeend', '<li>' + r.name + ' — ' + new Date(r.at).toISOString().slice(11, 16) + '</li>'); });</script>`,
  ),
};

describe('pages in a real browser', () => {
  let server: Server;
  let base = '';
  const session = new BrowserSession();
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/api/visits') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify([{ name: 'Mona', at: '2026-11-02T06:00:00Z' }, { name: 'Omar', at: '2026-11-02T08:30:00Z' }]));
      const p = PAGES[req.url ?? ''];
      res.writeHead(p ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(p ?? '');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await session.open();
  }, 60_000);
  afterAll(async () => {
    await session.close();
    server.close();
  });
  const check = (path: string) => checkTimeZone(session, `${base}${path}`, { allowPrivate: true });

  it('a page that prints UTC next to times it states with their offset: a bug, confirmed by a second visitor', async () => {
    const r = await check('/utc');
    expect(r.candidates).toEqual([expect.objectContaining({ ruleId: 'time-shown-in-utc', severity: 'S2', reproductions: 2, timezone: 'Asia/Riyadh' })]);
    expect(r.candidates[0]!.needsReview).toBeUndefined();
    expect(r.candidates[0]!.detail).toBe(
      `"Mona Haddad — 06:00": the page's own data (li[data-starts]) says 2026-11-02T09:00:00+03:00, which is 09:00 for a visitor in Asia/Riyadh; the page shows 06:00, the UTC time (2 times like this on the page).`,
    );
  }, 60_000);

  it('pages that print the visitor’s time, or the time they state, are fine', async () => {
    for (const p of ['/visitor', '/stated']) {
      const r = await check(p);
      expect([p, r.candidates, r.checked > 0]).toEqual([p, [], true]);
    }
  }, 60_000);

  it('times its API gives in UTC only, printed as UTC: for a person to review', async () => {
    const r = await check('/api-utc');
    expect(r.candidates).toEqual([expect.objectContaining({ ruleId: 'time-shown-in-utc', needsReview: true, reproductions: 2 })]);
    expect(r.candidates[0]!.detail).toContain("The page's API (/api/visits) gives 2026-11-02T06:00:00Z");
  }, 60_000);
});

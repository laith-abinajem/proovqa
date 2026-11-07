import { computeVerdict } from '@proov/core';
import { describe, expect, it, vi } from 'vitest';
import { IDLE_MS, ScanSteps, unfinishedRow, watchScan, watchTick, type WatchOptions } from './scan-steps.js';

const clock = (start = 1_000_000) => {
  let t = start;
  return { now: () => t, pass: (ms: number) => (t += ms) };
};
const states = (s: ScanSteps) => Object.fromEntries(s.view().map((r) => [r.key, r.state]));

describe('what a scan is doing after its pages', () => {
  it('moves through the steps, drops those that do not apply, and says how long each took', () => {
    const c = clock();
    const s = new ScanSteps(undefined, c.now);
    expect(s.begin('settings')).toBe(true);
    c.pass(5000);
    expect(s.begin('forms')).toBe(true);
    const view = states(s);
    expect(view['settings']).toBe('done');
    expect(view['forms']).toBe('active');
    // Earlier ones that never began do not apply to this scan; later ones may still come.
    expect(view['safari']).toBeUndefined();
    expect(view['journeys']).toBeUndefined();
    expect(view['many']).toBe('todo');
    expect(s.view().find((r) => r.key === 'settings')!.ms).toBe(5000);
    expect(s.view().find((r) => r.key === 'forms')!.startedAt).toBeDefined();
    s.end();
    expect(states(s)).toEqual({ settings: 'done', forms: 'done' });
  });

  it('what a scan knows it will not run is not offered as coming', () => {
    const s = new ScanSteps();
    s.ruleOut(['safari', 'checks', 'change-api']);
    expect(states(s)['safari']).toBeUndefined();
    expect(states(s)['change-api']).toBeUndefined();
    expect(states(s)['forms']).toBe('todo');
    // A step that runs stays, whatever is said after.
    s.begin('forms');
    s.ruleOut(['forms']);
    expect(states(s)['forms']).toBe('active');
  });

  it('never goes backwards, and stays between the pages and verifying', () => {
    const s = new ScanSteps();
    let last = 60;
    for (const key of ['safari', 'firefox', 'settings', 'privacy', 'forms', 'many'] as const) {
      s.begin(key);
      const p = s.percent();
      expect(p).toBeGreaterThanOrEqual(last);
      expect(p).toBeLessThanOrEqual(90);
      last = p;
    }
    s.end();
    expect(s.percent()).toBe(90);
  });

  it('a step that cannot run says why, and does not count as unfinished work of the scan', () => {
    const s = new ScanSteps();
    s.begin('safari');
    s.skip('it did not open a page within 20s');
    expect(s.view()[0]).toMatchObject({ key: 'safari', state: 'skipped', note: 'it did not open a page within 20s' });
    expect(s.current).toBeNull();
    expect(s.unfinished).toBe(false);
  });

  it('once stopping, a step does not begin, and the report names it', () => {
    const s = new ScanSteps();
    s.begin('settings');
    s.stop('asked');
    expect(s.begin('forms')).toBe(false);
    expect(s.begin('many')).toBe(false);
    expect(states(s)).toMatchObject({ settings: 'skipped', forms: 'skipped', many: 'skipped' });
    expect(s.notCovered()).toEqual(['You stopped the scan, so these did not finish: Visitor settings, Forms, Many users at once.']);
    expect(s.unfinished).toBe(true);
  });

  it('a step cut short by a stop is not shown as done; one out of time may finish', () => {
    const asked = new ScanSteps();
    asked.begin('forms');
    asked.stop('asked');
    asked.end();
    expect(asked.view()).toMatchObject([{ key: 'forms', state: 'skipped', note: 'asked' }]);
    expect(asked.notCovered()[0]).toBe('You stopped the scan, so these did not finish: Forms.');
    const time = new ScanSteps();
    time.begin('forms');
    time.stop('time');
    time.end();
    expect(time.view()).toMatchObject([{ key: 'forms', state: 'done' }]);
  });

  it('out of time says so in its own words, and a person stopping it afterwards still counts', () => {
    const s = new ScanSteps();
    s.stop('time');
    s.begin('forms');
    expect(s.notCovered()).toEqual(['The scan ran out of time, so these did not finish: Forms.']);
    s.stop('asked');
    expect(s.stopping).toBe('asked');
    expect(s.notCovered()).toEqual(['You stopped the scan, so these did not finish: Forms.']);
    const nothingLeft = new ScanSteps();
    nothingLeft.stop('asked');
    expect(nothingLeft.notCovered()[0]).toBe('You stopped the scan, so some pages or checks may not have run.');
  });
});

describe('a verdict for a scan that did not finish', () => {
  it('cannot be Ready, by the rule that what could not be tested never passes', () => {
    const s = new ScanSteps();
    s.stop('asked');
    s.begin('forms');
    expect(computeVerdict([], []).verdict).toBe('ready');
    const row = unfinishedRow(s);
    expect(computeVerdict([row], []).verdict).toBe('ready-with-risks');
    expect(row.note).toBe('You stopped the scan, so these did not finish: Forms.');
  });
});

describe('a step cut short', () => {
  it('says so once, for a stop or a hang, and not for one that finished', () => {
    const cut = vi.fn();
    const s = new ScanSteps(undefined, Date.now, cut);
    s.begin('settings');
    s.begin('forms');
    expect(cut).not.toHaveBeenCalled();
    s.stop('asked');
    s.end();
    expect(cut).toHaveBeenCalledTimes(1);
    const hung = vi.fn();
    const h = new ScanSteps(undefined, Date.now, hung);
    h.begin('touch');
    h.markHung(IDLE_MS);
    h.begin('many');
    expect(hung).toHaveBeenCalledTimes(1);
  });
});

describe('the watchdog', () => {
  const options = (o: Partial<WatchOptions> = {}) => ({
    stopRequested: vi.fn(async () => false),
    openBrowsers: () => 1,
    closeBrowsers: vi.fn(async () => undefined),
    stopBrowsers: vi.fn(async () => undefined),
    flush: vi.fn(async () => undefined),
    ...o,
  });

  it('leaves a step alone while anything moves', async () => {
    const c = clock();
    const s = new ScanSteps(undefined, c.now);
    s.begin('forms');
    const o = options();
    c.pass(IDLE_MS - 1000);
    await watchTick(s, o);
    s.touch();
    c.pass(IDLE_MS - 1000);
    await watchTick(s, o);
    expect(o.closeBrowsers).not.toHaveBeenCalled();
    expect(o.flush).toHaveBeenCalledTimes(2);
  });

  it('closes the browsers of a step that stopped moving, once, and the report says which', async () => {
    const c = clock();
    const s = new ScanSteps(undefined, c.now);
    s.begin('safari');
    const o = options();
    c.pass(IDLE_MS);
    await watchTick(s, o);
    await watchTick(s, o);
    expect(o.closeBrowsers).toHaveBeenCalledTimes(1);
    expect(s.notCovered()).toEqual(['Safari stopped responding for 5 minutes, so Proov closed its browser and moved on.']);
    expect(s.unfinished).toBe(true);
    s.begin('firefox');
    expect(s.view().find((r) => r.key === 'safari')).toMatchObject({ state: 'skipped', note: 'hung' });
  });

  it('with no browser open there is nothing to close: it waits', async () => {
    const c = clock();
    const s = new ScanSteps(undefined, c.now);
    s.begin('api');
    const o = options({ openBrowsers: () => 0 });
    c.pass(IDLE_MS * 2);
    await watchTick(s, o);
    expect(o.closeBrowsers).not.toHaveBeenCalled();
    expect(s.unfinished).toBe(false);
  });

  it('a stop closes the browsers at once, whatever is moving', async () => {
    const s = new ScanSteps();
    s.begin('forms');
    const o = options({ stopRequested: vi.fn(async () => true) });
    await watchTick(s, o);
    expect(s.stopping).toBe('asked');
    expect(o.stopBrowsers).toHaveBeenCalledTimes(1);
    expect(s.begin('many')).toBe(false);
  });

  it('a stop still counts once the scan is short of time', async () => {
    const s = new ScanSteps();
    s.stop('time');
    const o = options({ stopRequested: vi.fn(async () => true) });
    await watchTick(s, o);
    expect(s.stopping).toBe('asked');
    expect(o.stopBrowsers).toHaveBeenCalledTimes(1);
  });

  it('near the time limit it lets the running step finish and skips the rest', async () => {
    const c = clock();
    const s = new ScanSteps(undefined, c.now);
    s.begin('forms');
    const o = options({ softLimitAt: c.now() + 1000, now: c.now });
    await watchTick(s, o);
    expect(s.stopping).toBeNull();
    c.pass(1000);
    await watchTick(s, o);
    expect(s.stopping).toBe('time');
    expect(o.closeBrowsers).not.toHaveBeenCalled();
  });

  it('a look that fails does not stop the scan, and the next look still runs', async () => {
    const log = vi.fn();
    const flush = vi.fn().mockRejectedValueOnce(new Error('database away')).mockResolvedValue(undefined);
    const stopWatching = watchScan(new ScanSteps(), options({ flush, tickMs: 5, log }));
    await vi.waitFor(() => expect(flush.mock.calls.length).toBeGreaterThanOrEqual(2));
    stopWatching();
    expect(log.mock.calls[0]![0]).toMatch(/failed once: database away/);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { scanPageInBrowser } from './index.js';
import { BrowserSession, inBrowserScope, refuseBrowsers } from './session.js';

/** A session whose browser accepts the call and never answers, as WebKit does on an old Linux. */
const hanging = (newContext: () => Promise<unknown> = () => new Promise(() => {})) => {
  const s = new BrowserSession();
  const inside = s as unknown as { browser: unknown; egress: unknown };
  inside.browser = { newContext };
  // An open session also holds its way out; this one is never used, as nothing is sent.
  inside.egress = { url: 'http://127.0.0.1:9', close: async () => undefined };
  return s;
};

afterEach(() => {
  vi.useRealTimers();
});

describe('a stopped scan', () => {
  it('opens no browser and makes no session, whatever a step tries', async () => {
    const scope = new Set<BrowserSession>();
    refuseBrowsers(scope);
    await inBrowserScope(scope, async () => {
      await expect(new BrowserSession().open()).rejects.toThrow('the scan was stopped');
    });
    const open = hanging(async () => ({ on: () => undefined }));
    (open as unknown as { scope: unknown }).scope = scope;
    await expect(open.newContext()).rejects.toThrow('the scan was stopped');
  });

  it('another scan is not touched', async () => {
    refuseBrowsers(new Set());
    const ctx = { on: () => undefined, route: async () => undefined, addInitScript: async () => undefined, newPage: async () => ({}) };
    expect(await hanging(async () => ctx).newContext({ allowPrivate: true })).toBe(ctx);
  });
});

describe('a browser that does not answer', () => {
  it('fails a new session instead of hanging what asked', async () => {
    vi.useFakeTimers();
    const out = hanging().newContext();
    const check = expect(out).rejects.toThrow('the chromium browser did not open a session within 60s');
    await vi.advanceTimersByTimeAsync(60_000);
    await check;
  });

  it('closes a session that opens after everyone stopped waiting', async () => {
    vi.useFakeTimers();
    const close = vi.fn(async () => undefined);
    let open: (c: unknown) => void = () => {};
    const out = hanging(() => new Promise((r) => (open = r))).newContext();
    const check = expect(out).rejects.toThrow('did not open a session');
    await vi.advanceTimersByTimeAsync(60_000);
    await check;
    open({ close });
    await vi.advanceTimersByTimeAsync(0);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('says why it cannot open a page, in seconds', async () => {
    expect(await hanging().pageProblem(20)).toBe('it did not open a page within 0.02s');
    const refused = hanging(() => Promise.reject(new Error('Unknown setting: PushAPIEnabled\nmore')));
    expect(await refused.pageProblem(1000)).toBe('Unknown setting: PushAPIEnabled');
  });

  it('a browser that can open a page has nothing to say', async () => {
    const page = { close: async () => undefined };
    const ctx = { on: () => undefined, route: async () => undefined, addInitScript: async () => undefined, newPage: async () => page, close: async () => undefined };
    expect(await hanging(async () => ctx).pageProblem(1000)).toBeNull();
  });

  it('a session it could not make is no verdict on the page', async () => {
    const r = await scanPageInBrowser(hanging(() => Promise.reject(new Error('no session'))), 'https://shop.test/');
    expect(r).toMatchObject({ error: 'no session', browserProblem: true, candidates: [], shots: [] });
  });
});

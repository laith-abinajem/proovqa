// A change's API calls with a stand-in site: what is decided from their answers, with no browser.

import { describe, expect, it } from 'vitest';
import { apiWriteRefusal, runApiChecks } from './api-checks.js';

const O = 'https://shop.test';
type Reply = { status?: number; type?: string; text: string };

/** What a browser page opened on the site shows, where it ended up, or why it could not open. */
type Shown = { text: string; at?: string; movesTo?: string } | Error;

/** A site whose answer depends only on the address, like a cache that ignores who asks. */
function access(reply: (url: string) => Reply, shown?: Shown) {
  const opened: string[] = [];
  const context = {
    newPage: async () => {
      let at = '';
      return {
        goto: async (url: string) => {
          opened.push(url);
          if (shown instanceof Error) throw shown;
          at = shown?.at ?? url;
        },
        url: () => at,
        locator: () => ({
          innerText: async () => {
            if (shown instanceof Error) return '';
            at = shown?.movesTo ?? at;
            return shown?.text ?? '';
          },
        }),
        close: async () => {},
      };
    },
    request: {
      fetch: async (url: string) => {
        const r = reply(url);
        return { status: () => r.status ?? 200, headers: () => ({ 'content-type': r.type ?? 'application/json' }), text: async () => r.text };
      },
    },
    close: async () => {},
  };
  return { opened, newContext: async () => context as never, allowWrites: true, origin: O, site: `${O}/`, headers: {}, landingOf: () => undefined, refuse: () => null, sweep: [] };
}

const get = (name: string, path: string, more: object = {}) => ({ name, method: 'GET' as const, url: `${O}${path}`, verify: 'It answers', ...more });

describe('an address that gave an account someone else\'s data', () => {
  const accountNames = new Map([
    ['dana', 'dana@shop.test'],
    ['yusuf', 'yusuf@shop.test'],
  ]);
  const cached = access((url) => ({ text: JSON.stringify(url.endsWith('/api/me') ? { email: 'yusuf@shop.test' } : { orders: [] }) }));
  const asDana = get('Me as dana', '/api/me', { role: 'dana' });
  const asYusuf = get('Me as yusuf', '/api/me', { role: 'yusuf' });

  it('takes back the pass of the account that asked first, whichever order they ran in', async () => {
    for (const checks of [[asDana, asYusuf], [asYusuf, asDana]]) {
      const runs = await runApiChecks({ ...cached, checks, accountNames });
      const row = (name: string) => runs.find((r) => r.result.name === `API: ${name}`)!;
      expect(row('Me as dana').result.reason).toMatch(/holds another test account's data/);
      expect(row('Me as yusuf').result).toMatchObject({ outcome: 'not-verified', reason: expect.stringMatching(/may depend on who asked first/) });
      expect(row('Me as yusuf').proved).toBe(0);
    }
  });

  it('leaves another address alone, and another field of one GraphQL address', async () => {
    const orders = get('Orders', '/api/orders', { role: 'yusuf' });
    const runs = await runApiChecks({ ...cached, checks: [asDana, asYusuf, orders], accountNames });
    expect(runs.find((r) => r.result.name === 'API: Orders')!.result.outcome).toBe('passed');

    const asking = (query: string, role: string) => ({ name: query, method: 'POST' as const, url: `${O}/graphql`, role, verify: 'It answers', body: { query }, readOnly: true as const });
    const graph = access(() => ({ text: JSON.stringify({ data: { me: { email: 'yusuf@shop.test' } } }) }));
    const fields = await runApiChecks({ ...graph, checks: [asking('{ me { email } }', 'dana'), asking('{ me { email } }', 'yusuf')], accountNames });
    expect(fields.map((r) => r.result.outcome)).toEqual(['not-verified', 'not-verified']);
    const other = access((url) => ({ text: JSON.stringify(url && { data: { invoices: [] } }) }));
    const apart = await runApiChecks({ ...other, checks: [asking('{ invoices { id } }', 'yusuf')], accountNames });
    expect(apart[0]!.result.outcome).toBe('passed');
  });
});

describe('the second look at what a call answered', () => {
  const guess = get('List projects', '/api/projects', { expectFields: ['[].id', '[].name'] });
  const list = access(() => ({ text: JSON.stringify({ projects: [{ id: 1, name: 'a' }] }) }));
  const GUESSED = 'Its answer has [].id, [].name under another path: the check guessed its structure.';

  it('a check that only guessed the structure passes when its answer shows the promise', async () => {
    const heard: (string | null)[] = [];
    const [agreed] = await runApiChecks({ ...list, checks: [guess], reviewPass: async (_c, _s, answer) => (heard.push(answer), { tests: true }) });
    expect(agreed!.result.outcome).toBe('passed');
    expect(agreed!.result.reason).toBeUndefined();
    expect(agreed!.proved).toBe(1);
    expect(heard[0]).toContain('"projects"');
  });

  it('and is not called working when it does not, or when no look could be had', async () => {
    const [doubted] = await runApiChecks({ ...list, checks: [guess], reviewPass: async () => ({ tests: false, why: 'It lists nothing archived.' }) });
    expect(doubted!.result).toMatchObject({ outcome: 'not-verified', reason: 'It answered, but that does not show the promise: It lists nothing archived.' });
    const [unread] = await runApiChecks({ ...list, checks: [guess], reviewPass: async () => null });
    expect(unread!.result).toMatchObject({ outcome: 'not-verified', reason: GUESSED });
    const [noAi] = await runApiChecks({ ...list, checks: [guess] });
    expect(noAi!.result).toMatchObject({ outcome: 'not-verified', reason: GUESSED });
  });

  describe('an HTML page', () => {
    const page: Reply = { type: 'text/html; charset=utf-8', text: '<h1>the raw answer</h1>' };
    const heardWith = async (shown: Shown | undefined, reply: Reply, check: Parameters<typeof runApiChecks>[0]['checks'][number]) => {
      const heard: (string | null)[] = [];
      const site = access(() => reply, shown);
      await runApiChecks({ ...site, checks: [check], reviewPass: async (_c, _s, answer) => (heard.push(answer), { tests: true }) });
      return { said: heard[0], opened: site.opened };
    };

    it('is read in the browser, never from what the call answered', async () => {
      const { said, opened } = await heardWith({ text: 'Best sellers' }, page, get('Home', '/'));
      expect(said).toBe('Best sellers');
      expect(opened).toEqual([`${O}/`]);
    });

    it('is not read when it cannot be opened, or leads off the site', async () => {
      expect((await heardWith(new Error('page.goto: refused'), page, get('Home', '/'))).said).toBeNull();
      expect((await heardWith({ text: 'Elsewhere', at: 'https://elsewhere.test/' }, page, get('Home', '/'))).said).toBeNull();
      expect((await heardWith({ text: 'Elsewhere', movesTo: 'https://elsewhere.test/' }, page, get('Home', '/'))).said).toBeNull();
    });

    it('is opened only for a call that reads', async () => {
      const posted = await heardWith({ text: 'Saved' }, page, { name: 'Save', method: 'POST', url: `${O}/save`, verify: 'It saves', body: { a: 1 } });
      expect(posted.said).toBeNull();
      expect(posted.opened).toEqual([]);
    });

    it('anything else is not read at all', async () => {
      const plain = await heardWith({ text: 'x' }, { type: 'text/plain', text: 'k=v' }, get('Plain', '/x'));
      expect(plain.said).toBeNull();
      expect(plain.opened).toEqual([]);
    });
  });

  it('does not look again at an endpoint no plan chose', async () => {
    let looks = 0;
    const reviewPass = async () => (looks++, { tests: true as const });
    await runApiChecks({ ...access(() => ({ text: '{"a":1}' })), checks: [], sweep: [get('Other', '/api/other')], reviewPass });
    expect(looks).toBe(0);
  });
});

describe('a browser lost halfway', () => {
  it('keeps the calls already made, and says the others could not be', async () => {
    const site = access(() => ({ text: '{"a":1}' }));
    let calls = 0;
    const runs = await runApiChecks({
      ...site,
      checks: [get('First', '/api/a'), get('Second', '/api/b')],
      newContext: async () => {
        if (calls++ > 0) throw new Error('the scan was stopped');
        return site.newContext();
      },
    });
    expect(runs.map((r) => r.result.outcome)).toEqual(['passed', 'not-verified']);
    expect(runs[1]!.result.reason).toBe('The call could not be made: the scan was stopped');
  });
});

describe('the endpoints no plan chose', () => {
  it('a failure among them carries the request that reproduces it', async () => {
    const runs = await runApiChecks({ ...access(() => ({ status: 500, text: '{}' })), checks: [], sweep: [get('Other', '/api/other')] });
    const sweep = runs.find((r) => r.result.name === 'API: the other endpoints')!.result;
    expect(sweep.outcome).toBe('failed');
    expect(sweep.curl).toContain(`curl -X GET '${O}/api/other'`);
  });
});

describe('which planned API writes are never sent', () => {
  it('one that sets the current workspace is refused as a write, and only reading which it is goes', () => {
    expect(apiWriteRefusal('PUT', '/api/current-team')).toContain('another workspace');
    expect(apiWriteRefusal('POST', '/api/switch-workspace')).toContain('another workspace');
    expect(apiWriteRefusal('GET', '/api/current-team')).toBeNull();
    expect(apiWriteRefusal('POST', '/api/invoices')).toBeNull();
    expect(apiWriteRefusal('POST', '/api/items?switch=team')).toContain('another workspace');
    expect(apiWriteRefusal('POST', '/api/invoices?draft=1')).toBeNull();
  });
});

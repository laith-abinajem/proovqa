// A team's own tracker address (a self-managed GitLab, Jira) must lead to the internet: the
// connect request carries a token, and must never reach a machine on Proov's own network.
import { describe, expect, it } from 'vitest';
import { privateTrackerHost } from './host.js';
import { findTicketChecked, type TrackerConfig } from './index.js';

const gitlab = (host: string): TrackerConfig => ({ kind: 'gitlab', host, project: 'acme/shop', token: 'glpat-0123456789abcdefghij' });
const dns = (table: Record<string, string[]>) => async (host: string) => {
  const found = table[host];
  if (!found) throw new Error('ENOTFOUND');
  return found;
};

describe('a tracker on the team’s own address', () => {
  it('is refused when the address is, or leads to, a private network', async () => {
    const resolve = dns({ 'git.acme.test': ['93.184.216.34'], 'inside.acme.test': ['10.0.0.5'], 'mixed.acme.test': ['93.184.216.35', '127.0.0.1'] });
    expect(await privateTrackerHost(gitlab('https://git.acme.test'), resolve)).toBeNull();
    expect(await privateTrackerHost(gitlab('https://inside.acme.test'), resolve)).toBe('that address leads to a private network — Proov can only reach a tracker on the internet');
    expect(await privateTrackerHost(gitlab('https://mixed.acme.test'), resolve)).toMatch(/private network/);
    expect(await privateTrackerHost(gitlab('https://192.168.1.10'), resolve)).toBe('that address is on a private network — Proov can only reach a tracker on the internet');
    expect(await privateTrackerHost(gitlab('https://localhost'), resolve)).toMatch(/private network/);
    expect(await privateTrackerHost(gitlab('https://nowhere.acme.test'), resolve)).toBe('nowhere.acme.test could not be found — check the address');
    expect(await privateTrackerHost({ kind: 'jira', site: 'https://inside.acme.test', email: 'a@b.c', token: 'xxxxxxxxxxxx', project: 'WEB' }, resolve)).toMatch(/private network/);
  });

  it('GitHub and Linear have fixed addresses: nothing to look up', async () => {
    const never = async () => {
      throw new Error('looked up');
    };
    expect(await privateTrackerHost({ kind: 'github', token: 'github_pat_0123456789abcdefghij', repo: 'acme/shop' }, never)).toBeNull();
    expect(await privateTrackerHost({ kind: 'linear', apiKey: 'lin_api_0123456789abcdefghij', team: 'ENG' }, never)).toBeNull();
  });

  it('reading a ticket checks the address again, and sends nothing with the token to a private one', async () => {
    const sent: string[] = [];
    const f = (async (url: string) => {
      sent.push(url);
      return new Response(JSON.stringify(url.endsWith('/notes?per_page=8&sort=asc') ? [] : { title: 'Login', description: 'x', web_url: 'u', state: 'opened', labels: [] }), { status: 200 });
    }) as unknown as typeof fetch;
    const resolve = dns({ 'git.acme.test': ['93.184.216.34'], 'inside.acme.test': ['10.0.0.5'] });
    await expect(findTicketChecked(gitlab('https://inside.acme.test'), ['#7'], { resolve, f })).rejects.toThrow(/private network/);
    expect(sent).toEqual([]);
    expect((await findTicketChecked(gitlab('https://git.acme.test'), ['#7'], { resolve, f }))?.title).toBe('Login');
  });
});

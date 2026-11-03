// A team's own tracker address (a self-managed GitLab, Jira) must lead to the internet: every call
// carries their token, and must never reach a machine on Proov's own network.

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isPrivateOrReservedHost } from '@proov/safety';
import type { TrackerConfig } from './index.js';

export type ResolveHost = (host: string) => Promise<string[]>;

const defaultResolve: ResolveHost = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

/** Why the team's own tracker address may not be called, or null when it may. Checked on connect
 *  and again before each read, since where a name leads can change after it was saved. */
export async function privateTrackerHost(t: TrackerConfig, resolve: ResolveHost = defaultResolve): Promise<string | null> {
  const address = t.kind === 'gitlab' ? t.host : t.kind === 'jira' ? t.site : null;
  if (!address) return null;
  const host = new URL(address).hostname.replace(/^\[|\]$/g, '');
  if (isPrivateOrReservedHost(host)) return 'that address is on a private network — Proov can only reach a tracker on the internet';
  if (isIP(host)) return null;
  let addrs: string[];
  try {
    addrs = await resolve(host);
  } catch {
    return `${host} could not be found — check the address`;
  }
  return addrs.some(isPrivateOrReservedHost) ? 'that address leads to a private network — Proov can only reach a tracker on the internet' : null;
}

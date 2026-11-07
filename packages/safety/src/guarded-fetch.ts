// A fetch that reaches only public addresses: each connection is checked by the address it actually goes to, so a
// name resolving inward on its second lookup, a redirect hop and an address written as a number are all caught.
import { lookup as resolveName, type LookupAddress, type LookupOptions } from 'node:dns';
import { lookup as resolveAll } from 'node:dns/promises';
import { Agent, buildConnector, fetch as undiciFetch, type RequestInfo as UndiciRequestInfo, type RequestInit as UndiciRequestInit } from 'undici';
import { isPrivateOrReservedHost } from './network-guard.js';

const refusal = (host: string, address: string) =>
  Object.assign(new Error(`${host} leads to ${address}, a private or reserved address Proov does not open`), { code: 'EPROOVPRIVATE' });

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** The first private or reserved address a name resolves to, or null when every one is public. */
export async function inwardAddress(hostname: string, resolve: (host: string) => Promise<string[]> = async (h) => (await resolveAll(h, { all: true })).map((a) => a.address)): Promise<string | null> {
  return (await resolve(hostname)).find((a) => isPrivateOrReservedHost(a)) ?? null;
}

/** Answers that passed the check, kept a minute: a browser opens many connections to the same few names. A
 *  connection still goes to the very address that was checked. */
const CHECKED_MS = 60_000;
const MAX_CHECKED = 1000;
const checked = new Map<string, { at: number; addresses: LookupAddress[] }>();

/** The name's addresses, refused when any is private: a name that also points inward is not trusted to point out. */
export function publicLookup(hostname: string, options: LookupOptions, callback: LookupCallback): void {
  const answer = (addresses: LookupAddress[]) => {
    if (options.all) return callback(null, addresses);
    const first = addresses[0];
    if (!first) return callback(Object.assign(new Error(`${hostname} has no address`), { code: 'ENOTFOUND' }), []);
    callback(null, first.address, first.family);
  };
  const key = `${hostname}|${options.family ?? 0}`;
  const hit = checked.get(key);
  if (hit && Date.now() - hit.at < CHECKED_MS) return answer(hit.addresses);
  resolveName(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, []);
    const inward = addresses.find((a) => isPrivateOrReservedHost(a.address));
    if (inward) return callback(refusal(hostname, inward.address), []);
    checked.set(key, { at: Date.now(), addresses });
    if (checked.size > MAX_CHECKED) checked.delete(checked.keys().next().value!);
    answer(addresses);
  });
}

let agent: Agent | null = null;

/** One pool for guarded fetches. A socket opens through the checked lookup, and its address is checked again once
 *  connected, which covers an address written as a number (no lookup is made for one). */
function guardedAgent(): Agent {
  if (agent) return agent;
  const connect = buildConnector({ lookup: publicLookup });
  agent = new Agent({
    connect: (opts, callback) =>
      connect(opts, (err, socket) => {
        if (err) return callback(err, null);
        const address = socket.remoteAddress ?? '';
        if (!address || isPrivateOrReservedHost(address)) {
          socket.destroy();
          return callback(refusal(opts.hostname, address || 'an unknown address'), null);
        }
        callback(null, socket);
      }),
  });
  return agent;
}

/** `fetch` for addresses on the open internet only; `allowPrivate` (local development) gives the plain one. */
export function guardedFetch(o: { allowPrivate?: boolean } = {}): typeof fetch {
  if (o.allowPrivate) return fetch;
  const dispatcher = guardedAgent();
  const guarded = (input: UndiciRequestInfo, init?: UndiciRequestInit) => undiciFetch(input, { ...init, dispatcher });
  // undici's Request and Response are the platform's own classes in another package: the same calls work on both.
  return guarded as unknown as typeof fetch;
}

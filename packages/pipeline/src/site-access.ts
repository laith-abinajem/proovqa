// Site access — what Proov needs to reach a protected site at all:
//   - a firewall bypass header: a secret the owner adds to a skip rule in their firewall
//     (e.g. a Cloudflare WAF custom rule), so bot protection and challenges let ProovBot in.
//     Safer than allowlisting our IP addresses, which would let every Proov user past the wall.
//   - a staging password (HTTP basic auth) for preview / staging sites behind a browser prompt.
//   - an API token: for a backend with no login page, sent as a bearer token with API checks only.
//   - a test phone number: the owner's own, for forms that take only a local number. Proov's own are
//     reserved fictional numbers; no such range is known for every country, so it never makes one up.
// All are sealed like site passwords and sent only to the site's own host and subdomains.

import { randomBytes } from 'node:crypto';
import { seal, unseal, type VaultKey } from '@proov/auth-kit';
import { schema, type Db } from '@proov/db';
import { carriesSiteSecrets } from '@proov/safety';
import { eq } from 'drizzle-orm';

export const BYPASS_HEADER = 'x-proov-bypass';

/** What API checks call the saved token, where a page check names a test account. */
export const API_TOKEN_ROLE = 'API token';

export interface SiteAccessSummary {
  /** The bypass header and its value — shown to the owner, who copies them into the firewall. */
  bypass: { header: string; value: string } | null;
  basicAuth: { username: string } | null;
  /** An API token is saved; it never comes back. */
  apiToken: boolean;
  /** A test phone number is saved; it never comes back. */
  testPhone: boolean;
  /** False when a secret was saved under a different vault key and must be set again. */
  readable: boolean;
}

async function row(db: Db, projectId: string) {
  const [r] = await db.select().from(schema.siteAccess).where(eq(schema.siteAccess.projectId, projectId));
  return r ?? null;
}

async function upsert(db: Db, projectId: string, set: Partial<typeof schema.siteAccess.$inferInsert>) {
  await db
    .insert(schema.siteAccess)
    .values({ projectId, ...set, updatedAt: new Date() })
    .onConflictDoUpdate({ target: schema.siteAccess.projectId, set: { ...set, updatedAt: new Date() } });
}

export async function getSiteAccess(db: Db, vk: VaultKey, projectId: string): Promise<SiteAccessSummary> {
  const r = await row(db, projectId);
  const out: SiteAccessSummary = { bypass: null, basicAuth: null, apiToken: false, testPhone: false, readable: true };
  if (!r) return out;
  out.apiToken = !!r.apiToken;
  out.testPhone = !!r.testPhone;
  try {
    if (r.bypassHeader && r.bypassSecret) out.bypass = { header: r.bypassHeader, value: unseal(r.bypassSecret, vk, projectId) };
    if (r.basicAuth) out.basicAuth = { username: (JSON.parse(unseal(r.basicAuth, vk, projectId)) as { username: string }).username };
  } catch {
    out.readable = false;
  }
  return out;
}

/** Make a new bypass secret (the old one stops working once the firewall rule is updated). */
export async function rotateBypass(db: Db, vk: VaultKey, projectId: string): Promise<{ header: string; value: string }> {
  const value = randomBytes(24).toString('base64url');
  await upsert(db, projectId, { bypassHeader: BYPASS_HEADER, bypassSecret: seal(value, vk, projectId) });
  return { header: BYPASS_HEADER, value };
}

export async function clearBypass(db: Db, projectId: string): Promise<void> {
  await upsert(db, projectId, { bypassHeader: null, bypassSecret: null });
}

export async function setBasicAuth(db: Db, vk: VaultKey, projectId: string, username: string, password: string): Promise<void> {
  await upsert(db, projectId, { basicAuth: seal(JSON.stringify({ username, password }), vk, projectId) });
}

export async function clearBasicAuth(db: Db, projectId: string): Promise<void> {
  await upsert(db, projectId, { basicAuth: null });
}

export async function setApiToken(db: Db, vk: VaultKey, projectId: string, token: string): Promise<void> {
  await upsert(db, projectId, { apiToken: seal(token, vk, projectId) });
}

export async function clearApiToken(db: Db, projectId: string): Promise<void> {
  await upsert(db, projectId, { apiToken: null });
}

export async function setTestPhone(db: Db, vk: VaultKey, projectId: string, phone: string): Promise<void> {
  await upsert(db, projectId, { testPhone: seal(phone, vk, projectId) });
}

export async function clearTestPhone(db: Db, projectId: string): Promise<void> {
  await upsert(db, projectId, { testPhone: null });
}

/** The saved test phone number, or null when there is none or it was sealed under another vault key. */
export async function testPhoneOf(db: Db, vk: VaultKey, projectId: string): Promise<string | null> {
  const r = await row(db, projectId);
  if (!r?.testPhone) return null;
  try {
    return unseal(r.testPhone, vk, projectId);
  } catch (e) {
    console.warn(`[site-access] the saved test phone could not be opened: ${(e as Error).message.split('\n')[0]}`);
    return null;
  }
}

/** The saved API token, or null when there is none or it was sealed under another vault key. */
export async function apiTokenOf(db: Db, vk: VaultKey, projectId: string): Promise<string | null> {
  const r = await row(db, projectId);
  if (!r?.apiToken) return null;
  try {
    return unseal(r.apiToken, vk, projectId);
  } catch (e) {
    console.warn(`[site-access] the saved API token could not be opened: ${(e as Error).message.split('\n')[0]}`);
    return null;
  }
}

/** The headers Proov sends to the site (bypass header, staging password); {} when none. */
export async function siteHeaders(db: Db, vk: VaultKey, projectId: string): Promise<Record<string, string>> {
  const r = await row(db, projectId);
  if (!r) return {};
  const h: Record<string, string> = {};
  if (r.bypassHeader && r.bypassSecret) h[r.bypassHeader] = unseal(r.bypassSecret, vk, projectId);
  if (r.basicAuth) {
    const { username, password } = JSON.parse(unseal(r.basicAuth, vk, projectId)) as { username: string; password: string };
    h['authorization'] = `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`;
  }
  return h;
}

const MAX_HOPS = 20;

/** `fetch` that adds `headers` to requests on `site` (and its subdomains, over its own scheme) only. Redirects are
 *  followed here, hop by hop, so a hop that leaves the site goes without them. */
export function siteFetch(headers: Record<string, string>, site: string, base: typeof fetch): typeof fetch {
  if (!Object.keys(headers).length) return base;
  const send = (url: string, init: RequestInit | undefined, follow: RequestRedirect) => {
    if (!carriesSiteSecrets(url, site)) return base(url, { ...init, redirect: follow });
    const merged = new Headers(init?.headers);
    for (const [k, v] of Object.entries(headers)) merged.set(k, v);
    return base(url, { ...init, headers: merged, redirect: 'manual' });
  };
  return (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const follow = init?.redirect ?? 'follow';
    let at = url;
    let ask = init;
    let res = await send(at, ask, follow);
    for (let hop = 0; follow === 'follow' && res.status >= 300 && res.status < 400 && hop < MAX_HOPS; hop++) {
      const location = res.headers.get('location');
      if (!location) break;
      at = new URL(location, at).toString();
      // As a browser does: 307 and 308 keep the method and body; the others ask again with GET (a HEAD stays a HEAD).
      if (res.status !== 307 && res.status !== 308) ask = { ...ask, method: ask?.method?.toUpperCase() === 'HEAD' ? 'HEAD' : 'GET', body: null };
      res = await send(at, ask, follow);
    }
    return res;
  }) as typeof fetch;
}

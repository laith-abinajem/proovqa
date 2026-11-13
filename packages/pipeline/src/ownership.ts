// Is the site still its owner's? The proof they placed (a tag on the home page, a file, a DNS record) is read when
// they verify, and again before every scan that would send the site test data (02-architecture § Ownership & consent).
import { resolveTxt as dnsTxt } from 'node:dns/promises';
import { schema, type Db } from '@proov/db';
import { metaContents } from '@proov/profiler';
import { isOnSite, readCappedText } from '@proov/safety';
import { eq } from 'drizzle-orm';
import { latestVerification } from './project.js';

const OWNERSHIP_METHODS = ['meta', 'file', 'dns'] as const;
export type OwnershipMethod = (typeof OWNERSHIP_METHODS)[number];
export const isOwnershipMethod = (m: unknown): m is OwnershipMethod => OWNERSHIP_METHODS.includes(m as OwnershipMethod);

export interface OwnershipProof {
  origin: string;
  method: OwnershipMethod;
  token: string;
}

/** How the proof is read: the fetch the site is reached through, as ProovBot, and the DNS lookup (a test's stand-in). */
export interface OwnershipReader {
  fetch: typeof fetch;
  userAgent: string;
  resolveTxt?: (host: string) => Promise<string[][]>;
}

export interface OwnershipResult {
  ok: boolean;
  detail: string;
}

/** Whether the owner's proof is on `origin` now. Active testing also needs HTTPS, so a proof on a plain-http site is not enough. */
export async function checkOwnership(p: OwnershipProof, r: OwnershipReader): Promise<OwnershipResult> {
  const open = (u: string) => r.fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { 'user-agent': r.userAgent } });
  let ok = false;
  let detail = '';
  try {
    if (p.method === 'meta') {
      // The home page may move to www or https on the same site; a tag on another site proves nothing about this one.
      let at = `${p.origin}/`;
      let res = await open(at);
      for (let hop = 0; res.status >= 300 && res.status < 400; hop++) {
        const location = res.headers.get('location');
        if (!location) break;
        if (hop === 5) throw new Error('the home page redirects more than 5 times');
        const next = new URL(location, at).toString();
        if (!isOnSite(next, p.origin)) throw new Error(`the home page sends visitors to ${new URL(next).host}, another site: put the tag on ${p.origin}/ itself`);
        at = next;
        res = await open(at);
      }
      ok = metaContents((await readCappedText(res, 300_000)).text, 'proov-verification').includes(p.token);
      detail = ok ? 'meta tag found in <head>' : 'meta tag not found in the root page <head>';
    } else if (p.method === 'file') {
      const res = await open(`${p.origin}/.well-known/proov-verification.txt`);
      ok = res.status === 200 && (await readCappedText(res, 10_000)).text.includes(p.token);
      detail = ok ? 'file found' : `file not found at the exact path (HTTP ${res.status}, redirects not allowed)`;
    } else {
      const txt = (await (r.resolveTxt ?? dnsTxt)(new URL(p.origin).hostname)).map((x) => x.join(''));
      ok = txt.includes(`proov-verification=${p.token}`);
      detail = ok ? 'TXT record found' : 'TXT record not found (DNS can take a few minutes)';
    }
  } catch (e) {
    detail = (e as Error).message;
  }
  if (ok && !p.origin.startsWith('https://')) return { ok: false, detail: 'verification found, but active testing requires HTTPS' };
  return { ok, detail };
}

/** Reads a verified site's proof again, by the method it was verified with, and records what was found.
 *  Null when the site was never verified: there is nothing to re-check. */
export async function recheckOwnership(db: Db, projectId: string, r: OwnershipReader): Promise<OwnershipResult | null> {
  const v = await latestVerification(db, projectId);
  if (!v) return null;
  const [p] = await db.select({ origin: schema.projects.origin }).from(schema.projects).where(eq(schema.projects.id, projectId));
  const result =
    p?.origin && isOwnershipMethod(v.method) ? await checkOwnership({ origin: p.origin, method: v.method, token: v.token }, r) : { ok: false, detail: `a site verified by "${v.method}" cannot be checked again here` };
  await db
    .update(schema.domainVerifications)
    .set({ lastCheckedAt: new Date(), lastResult: result.ok, ...(result.ok ? { verifiedAt: new Date() } : {}) })
    .where(eq(schema.domainVerifications.id, v.id));
  return result;
}

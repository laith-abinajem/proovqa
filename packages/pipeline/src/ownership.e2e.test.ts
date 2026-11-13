// Before a scan sends a site test data, its owner's proof is read again: a site verified an hour ago whose tag is gone
// now is not its owner's any more as far as Proov knows. Needs Postgres (proov_test).

import { createDb, schema } from '@proov/db';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { cleanupScan } from './cleanup.js';
import { checkOwnership, recheckOwnership } from './ownership.js';
import { createScan, getOrCreateProject, isVerified } from './project.js';
import { freshSite, TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);

const SITE = 'https://owned-shop.test';
const TOKEN = 'proov-verify-0123456789abcdef0123456789abcdef';
const tagged = `<html><head><meta name="proov-verification" content="${TOKEN}"></head><body>Home</body></html>`;
/** The site as Proov reads it: its home page, and where each request went. */
const siteShowing = (home: string, asked: string[] = []) => ({
  fetch: (async (url: string | URL | Request) => {
    asked.push(String(url));
    return new Response(home, { status: 200, headers: { 'content-type': 'text/html' } });
  }) as typeof fetch,
  userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)',
});

let projectId = '';
async function verifiedAnHourAgo(origin: string): Promise<void> {
  await freshSite(db, origin);
  projectId = (await getOrCreateProject(db, origin)).projectId;
  const hourAgo = new Date(Date.now() - 3600_000);
  await db.insert(schema.domainVerifications).values({ projectId, host: new URL(origin).hostname, method: 'meta', token: TOKEN, verifiedAt: hourAgo, lastCheckedAt: hourAgo, lastResult: true });
}
const row = async () => (await db.select().from(schema.domainVerifications).where(eq(schema.domainVerifications.projectId, projectId)))[0]!;

describe('the owner proof is read again before test data is sent', () => {
  beforeEach(() => verifiedAnHourAgo(SITE));

  it('keeps a site whose tag is still on its home page, and notes when it looked', async () => {
    const asked: string[] = [];
    expect(await recheckOwnership(db, projectId, siteShowing(tagged, asked))).toEqual({ ok: true, detail: 'meta tag found in <head>' });
    expect(asked).toEqual([`${SITE}/`]);
    expect((await row()).lastCheckedAt!.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(await isVerified(db, projectId)).toBe(true);
  });

  it('stops a site whose tag is gone, though it was verified an hour ago', async () => {
    expect(await isVerified(db, projectId)).toBe(true);
    expect(await recheckOwnership(db, projectId, siteShowing('<html><head></head><body>Home</body></html>'))).toEqual({ ok: false, detail: 'meta tag not found in the root page <head>' });
    expect((await row()).lastResult).toBe(false);
    expect(await isVerified(db, projectId)).toBe(false);
  });

  it('deletes no test records on a site whose proof cannot be read again now', async () => {
    // Verified an hour ago by a way Proov cannot read again itself: nothing is deleted until the owner verifies again.
    await db.update(schema.domainVerifications).set({ method: 'platform-app' }).where(eq(schema.domainVerifications.projectId, projectId));
    const scanId = await createScan(db, SITE);
    await expect(cleanupScan(scanId, { db, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)' })).rejects.toThrow(
      'test records are only deleted on sites whose owner is verified: checked again, a site verified by "platform-app" cannot be checked again here',
    );
  }, 60_000);

  it('has nothing to check on a site that was never verified', async () => {
    await db.delete(schema.domainVerifications).where(eq(schema.domainVerifications.projectId, projectId));
    expect(await recheckOwnership(db, projectId, siteShowing(tagged))).toBeNull();
  });
});

describe('what counts as the owner proof', () => {
  it('a DNS record holding the token, on an https site', async () => {
    const reader = { ...siteShowing(''), resolveTxt: async () => [['proov-verification=', TOKEN.slice(0, 20), TOKEN.slice(20)]] };
    expect(await checkOwnership({ origin: SITE, method: 'dns', token: TOKEN }, reader)).toEqual({ ok: true, detail: 'TXT record found' });
  });

  it('not a tag on a plain-http site, as test data would travel unencrypted', async () => {
    expect(await checkOwnership({ origin: 'http://owned-shop.test', method: 'meta', token: TOKEN }, siteShowing(tagged))).toEqual({ ok: false, detail: 'verification found, but active testing requires HTTPS' });
  });
});

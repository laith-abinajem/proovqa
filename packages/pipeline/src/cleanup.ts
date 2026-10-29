// Delete the test records a scan's forms created ("Delete test records", owner's click). Only
// records in that scan's own ledger are touched, and each one only when all of these hold:
//   - the site's owner is verified, and the record's address is on the site;
//   - the address names one record: its last part is an id (/addresses/42) — never a list
//     (/customers), so a redirect to an index page can never become a delete of the index;
//   - read back first, the record shows what Proov entered ("Proov Test", "[QA TEST …]").
// Then one DELETE to that address, with the same account that created it. Everything else is
// kept and listed with what to look for, so the owner can remove it by hand. Deleting through
// the site's screens (no address in the answer) needs the AI flow agent — not here.

import { templatePath } from '@proov/api-testing';
import type { VaultKey } from '@proov/auth-kit';
import { BrowserSession } from '@proov/browser';
import { schema, type Db } from '@proov/db';
import { isOnSite, isPrivateOrReservedHost } from '@proov/safety';
import { eq } from 'drizzle-orm';
import type { CreatedRecord, FormReport } from './forms.js';
import { loginsForScan, openCredentials, type TestInbox } from './logins.js';
import { isVerified } from './project.js';
import { RoleSession } from './role-session.js';
import { siteHeaders } from './site-access.js';

type BrowserContext = Awaited<ReturnType<BrowserSession['newContext']>>;

export interface CleanupOptions {
  db: Db;
  /** A browser to use; without one, cleanup opens and closes its own. */
  session?: BrowserSession;
  vaultKey?: VaultKey;
  inbox?: TestInbox;
  /** LOCAL_DEV_TRUST_TARGETS — treat targets as owner-verified (local dev only). */
  trustTargets?: boolean;
}

export interface CleanupSummary {
  at: string;
  deleted: number;
  gone: number;
  kept: number;
  failed: number;
}

/** True when the address points at one record (its last part looks like an id). */
export function namesOneRecord(url: string): boolean {
  try {
    const last = new URL(url).pathname.replace(/\/$/, '').split('/').pop() ?? '';
    return !!last && templatePath(`/${last}`) === '/:id';
  } catch {
    return false;
  }
}

const html = (m: string) => m.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Whether the answer shows what Proov entered — as typed, or escaped in JSON or HTML. */
export function showsMarker(body: string, marker: string[]): boolean {
  return marker.some((m) => m.length >= 4 && [m, JSON.stringify(m).slice(1, -1), html(m), html(m).replace(/'/g, '&#39;')].some((v) => body.includes(v)));
}

export interface CleanupResult {
  summary: CleanupSummary;
  /** The scan's form reports with each record's cleanup result. */
  reports: FormReport[];
}

export async function cleanupScan(scanId: string, opts: CleanupOptions): Promise<CleanupResult> {
  if (opts.session) return cleanWith(scanId, opts, opts.session);
  const session = new BrowserSession();
  await session.open();
  try {
    return await cleanWith(scanId, opts, session);
  } finally {
    await session.close().catch((e: unknown) => console.warn(`[cleanup] closing the browser failed: ${(e as Error).message}`));
  }
}

async function cleanWith(scanId: string, o: CleanupOptions, browser: BrowserSession): Promise<CleanupResult> {
  const [scan] = await o.db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  if (!scan) throw new Error('scan not found');
  const target = scan.target;
  if (!target) throw new Error('this scan has no website address');
  const coverage = (scan.coverage ?? {}) as { forms?: { reports?: FormReport[]; cleanup?: CleanupSummary } };
  const reports = coverage.forms?.reports ?? [];
  const at = new Date().toISOString();
  const verified = o.trustTargets || (await isVerified(o.db, scan.projectId));
  if (!verified) throw new Error('test records are only deleted on sites whose owner is verified');

  let host = '';
  try {
    host = new URL(target).hostname;
  } catch {
    // a file target has no host and no records
  }
  const allowPrivate = !!o.trustTargets && (host === 'localhost' || isPrivateOrReservedHost(host));
  const headers = o.vaultKey ? await siteHeaders(o.db, o.vaultKey, scan.projectId) : {};
  const siteOpt = Object.keys(headers).length ? { siteHeaders: { site: target, headers } } : {};
  const contexts: BrowserContext[] = [];
  const byRole = new Map<string, BrowserContext | null>();
  const contextFor = async (role: string | undefined): Promise<BrowserContext | null> => {
    const key = role ?? '';
    if (byRole.has(key)) return byRole.get(key)!;
    let ctx: BrowserContext | null = null;
    if (!role) {
      ctx = await browser.newContext({ allowPrivate, ...siteOpt });
    } else if (o.vaultKey) {
      // The record was made logged in: delete it with the same account.
      const [row] = await loginsForScan(o.db, scan.projectId, [role]);
      if (row) {
        const run = new RoleSession(row.id, role, openCredentials(row, o.vaultKey, o.inbox), { allowPrivate, ...siteOpt });
        if ((await run.login(browser)).ok && run.state) ctx = await browser.newContext({ allowPrivate, ...siteOpt, storageState: run.state });
      }
    }
    if (ctx) contexts.push(ctx);
    byRole.set(key, ctx);
    return ctx;
  };

  const sum: CleanupSummary = { at, deleted: 0, gone: 0, kept: 0, failed: 0 };
  const done = (r: CreatedRecord, result: NonNullable<CreatedRecord['cleanup']>['result'], detail: string) => {
    r.cleanup = { result, detail, at };
    sum[result]++;
  };
  try {
    for (const report of reports) {
      for (const r of report.records ?? []) {
        if (r.cleanup?.result === 'deleted' || r.cleanup?.result === 'gone') {
          sum[r.cleanup.result]++;
          continue;
        }
        const made = `made by “${r.case}” on ${report.pageUrl}`;
        const where = r.marker.length ? `Look for ${r.marker.map((m) => `“${m.length > 40 ? `${m.slice(0, 40)}…` : m}”`).join(' or ')} (${made}).` : `Look for an entry made of spaces only (${made}).`;
        if (!r.resource) {
          done(r, 'kept', `The site did not say where the record lives, so Proov cannot delete it. ${where}`);
          continue;
        }
        if (!isOnSite(r.resource, target) || !namesOneRecord(r.resource)) {
          done(r, 'kept', `Its address (${r.resource}) is not one record on the site, so Proov does not delete it. ${where}`);
          continue;
        }
        const ctx = await contextFor(report.role);
        if (!ctx) {
          done(r, 'kept', `It was made logged in as "${report.role}", and that test login is gone or no longer works. ${where}`);
          continue;
        }
        try {
          const read = await ctx.request.get(r.resource, { headers, failOnStatusCode: false, timeout: 20_000 });
          const body = await read.text().catch(() => '');
          if (read.status() === 404 || read.status() === 410) {
            done(r, 'gone', 'Already gone.');
            continue;
          }
          if (!read.ok()) {
            done(r, 'kept', `Reading it back answered HTTP ${read.status()}, so Proov could not confirm it is its record. ${where}`);
            continue;
          }
          if (!showsMarker(body, r.marker)) {
            done(r, 'kept', `Read back, it does not show what Proov entered — not deleted, to be safe. ${where}`);
            continue;
          }
          const del = await ctx.request.delete(r.resource, { headers, failOnStatusCode: false, timeout: 20_000 });
          if (del.ok()) done(r, 'deleted', `Deleted (HTTP ${del.status()}).`);
          else if (del.status() === 404 || del.status() === 410) done(r, 'gone', 'Already gone.');
          else done(r, 'failed', `The site did not allow deleting it (HTTP ${del.status()}). ${where}`);
        } catch (e) {
          done(r, 'failed', `${(e as Error).message.split('\n')[0]}. ${where}`);
        }
      }
    }
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
  }
  const forms = { ...(coverage.forms ?? {}), reports, cleanup: sum };
  await o.db
    .update(schema.scans)
    .set({ coverage: { ...coverage, forms } })
    .where(eq(schema.scans.id, scanId));
  return { summary: sum, reports };
}

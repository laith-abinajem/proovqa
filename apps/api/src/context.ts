// Shared state and helpers for the API route modules.

import type { VaultKey } from '@proov/auth-kit';
import type { Config } from '@proov/config';
import type { TestInbox } from '@proov/pipeline';
import { schema, type Db } from '@proov/db';
import { buildReportData, isVerified } from '@proov/pipeline';
import type { ReportData } from '@proov/report';
import type { Storage } from '@proov/storage';
import { eq } from 'drizzle-orm';

export interface ApiContext {
  cfg: Config;
  db: Db;
  storage: Storage;
  /** Opens and seals site-login passwords (from VAULT_KEY). */
  vaultKey: VaultKey;
  /** Test inbox for logins whose sign-in codes or links come by email; absent = off. */
  inbox?: TestInbox;
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export const artifactPath = (key: string) => `/artifacts/${key}`;

type ScanRow = typeof schema.scans.$inferSelect;

/** Security details stay hidden for websites whose owner has not verified the domain. */
export async function hideSecurityFor(ctx: ApiContext, scan: Pick<ScanRow, 'projectId' | 'target'>): Promise<boolean> {
  if (ctx.cfg.LOCAL_DEV_TRUST_TARGETS) return false;
  if (!/^https?:/.test(scan.target ?? '')) return false; // local files are your own
  return !(await isVerified(ctx.db, scan.projectId));
}

export async function scanById(ctx: ApiContext, id: string): Promise<ScanRow | null> {
  const [scan] = await ctx.db.select().from(schema.scans).where(eq(schema.scans.id, id));
  return scan ?? null;
}

/** Image src as a data URI — for self-contained files (evidence zip, shared reports). */
export function embeddedAssetSrc(ctx: ApiContext) {
  return async (key: string) => {
    const o = await ctx.storage.get(key);
    return o ? `data:${o.contentType};base64,${o.body.toString('base64')}` : '';
  };
}

/** Report data for a finished scan with the right visibility rules applied. */
export async function reportDataFor(
  ctx: ApiContext,
  scan: ScanRow,
  opts: { assetSrc?: (key: string) => string | Promise<string>; forceHideSecurity?: boolean } = {},
): Promise<ReportData | null> {
  const hide = opts.forceHideSecurity || (await hideSecurityFor(ctx, scan));
  return buildReportData(ctx.db, scan.id, { assetSrc: opts.assetSrc ?? artifactPath, hideSecurity: hide });
}

/** Validate a scan/monitor target typed by a user: an http(s) URL or a local file path. */
export function cleanTarget(raw: unknown): { target: string } | { error: string } {
  const target = String(raw ?? '').trim();
  if (!target) return { error: 'target is required' };
  if (target.length > 2000) return { error: 'target too long' };
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) && !/^https?:\/\//i.test(target)) return { error: 'only http(s) addresses or local files can be scanned' };
  return { target };
}

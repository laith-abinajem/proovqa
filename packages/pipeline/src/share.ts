// Share links: a read-only report for people without a Proov account (agency → client,
// developer → owner). Random token in the URL; only its HMAC is stored, so a database leak
// does not leak working links. Every link expires and can be revoked; security details are
// never included in a shared report.

import { createHmac, randomBytes } from 'node:crypto';
import { schema, type Db } from '@proov/db';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';

export type ShareMode = 'owner' | 'developer';

const hashToken = (token: string, secret: string) => createHmac('sha256', secret).update(token).digest('hex');

export async function createShareLink(
  db: Db,
  scanId: string,
  opts: { mode: ShareMode; lang: 'en' | 'ar'; days: number; secret: string },
): Promise<{ id: string; token: string; expiresAt: Date }> {
  const days = Math.min(Math.max(Math.round(opts.days), 1), 90);
  const token = randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + days * 24 * 3600_000);
  const [row] = await db
    .insert(schema.shareLinks)
    .values({ scanId, tokenHash: hashToken(token, opts.secret), mode: opts.mode, lang: opts.lang, expiresAt })
    .returning({ id: schema.shareLinks.id });
  return { id: row!.id, token, expiresAt };
}

/** Resolve a token to its scan if the link is live; counts the view. */
export async function resolveShareLink(db: Db, token: string, secret: string): Promise<{ scanId: string; mode: ShareMode; lang: 'en' | 'ar' } | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [row] = await db
    .update(schema.shareLinks)
    .set({ views: sql`${schema.shareLinks.views} + 1` })
    .where(and(eq(schema.shareLinks.tokenHash, hashToken(token, secret)), isNull(schema.shareLinks.revokedAt), gt(schema.shareLinks.expiresAt, new Date())))
    .returning();
  if (!row) return null;
  return { scanId: row.scanId, mode: row.mode === 'developer' ? 'developer' : 'owner', lang: row.lang === 'ar' ? 'ar' : 'en' };
}

export async function listShareLinks(db: Db, scanId: string) {
  return db
    .select({
      id: schema.shareLinks.id,
      mode: schema.shareLinks.mode,
      lang: schema.shareLinks.lang,
      expiresAt: schema.shareLinks.expiresAt,
      revokedAt: schema.shareLinks.revokedAt,
      views: schema.shareLinks.views,
      createdAt: schema.shareLinks.createdAt,
    })
    .from(schema.shareLinks)
    .where(eq(schema.shareLinks.scanId, scanId))
    .orderBy(desc(schema.shareLinks.createdAt));
}

export async function revokeShareLink(db: Db, id: string): Promise<boolean> {
  const rows = await db
    .update(schema.shareLinks)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.shareLinks.id, id), isNull(schema.shareLinks.revokedAt)))
    .returning({ id: schema.shareLinks.id });
  return rows.length > 0;
}

// Share links (read-only report for people without an account; expiring, revocable).
//   POST   /api/scans/:id/share {mode, lang, days}   -> { id, url, expiresAt }
//   GET    /api/scans/:id/shares                     -> links with views / expiry / revoked
//   DELETE /api/shares/:id                           -> revoke
//   GET    /share/:token                             -> the shared report (security details never included)

import { schema } from '@proov/db';
import { createShareLink, listShareLinks, resolveShareLink, revokeShareLink } from '@proov/pipeline';
import { renderReportHtml } from '@proov/report';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { embeddedAssetSrc, isUuid, memberOf, orgScan, reportDataFor, type ApiContext } from '../context.js';

export function registerShareRoutes(app: FastifyInstance, ctx: ApiContext): void {
  app.post('/api/scans/:id/share', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const scan = await orgScan(ctx, req, id);
    if (!scan) return reply.code(404).send({ error: 'scan not found' });
    if (scan.status !== 'done') return reply.code(409).send({ error: `scan is ${scan.status}` });
    const b = (req.body ?? {}) as { mode?: string; lang?: string; days?: number };
    const link = await createShareLink(ctx.db, id, {
      mode: b.mode === 'developer' ? 'developer' : 'owner',
      lang: b.lang === 'ar' ? 'ar' : 'en',
      days: Number(b.days ?? 14) || 14,
      secret: ctx.cfg.SHARE_SECRET,
    });
    await ctx.db.insert(schema.auditLog).values({ orgId: memberOf(req).orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action: 'share.create', target: id, meta: { linkId: link.id } });
    return { id: link.id, url: `${ctx.cfg.PUBLIC_BASE_URL}/share/${link.token}`, expiresAt: link.expiresAt };
  });

  app.get('/api/scans/:id/shares', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    if (!(await orgScan(ctx, req, id))) return reply.code(404).send({ error: 'scan not found' });
    return listShareLinks(ctx.db, id);
  });

  app.delete('/api/shares/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const [link] = await ctx.db.select({ scanId: schema.shareLinks.scanId }).from(schema.shareLinks).where(eq(schema.shareLinks.id, id));
    if (!link || !(await orgScan(ctx, req, link.scanId))) return reply.code(404).send({ error: 'link not found or already revoked' });
    const ok = await revokeShareLink(ctx.db, id);
    return ok ? { ok } : reply.code(404).send({ error: 'link not found or already revoked' });
  });

  app.get('/share/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex, nofollow').header('referrer-policy', 'no-referrer');
    // Public: nobody is signed in, and the link itself is the permission — the scan it was made
    // for, whoever opens it — so it is read with the owner's handle.
    const asSystem = { ...ctx, db: ctx.systemDb };
    const link = await resolveShareLink(asSystem.db, token, ctx.cfg.SHARE_SECRET);
    if (!link) return reply.code(404).type('text/html').send('<!doctype html><meta charset="utf-8"><title>Link expired</title><p style="font-family:sans-serif">This Proov link has expired or was revoked.</p>');
    const [scan] = await asSystem.db.select().from(schema.scans).where(eq(schema.scans.id, link.scanId));
    const data = scan ? await reportDataFor(asSystem, scan, { assetSrc: embeddedAssetSrc(ctx), forceHideSecurity: true }) : null;
    if (!data) return reply.code(404).send({ error: 'report not found' });
    return reply.type('text/html').send(renderReportHtml(data, link.lang, { mode: link.mode, theme: 'light' }));
  });
}

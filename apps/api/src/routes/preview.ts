// Plan preview: discover pages and show what a scan would test, before running it.
//   POST /api/preview {target, maxPages?, maxFullPages?, lightBrowser?, logins?}
// When the site has usable test logins (and logins is not false), the preview says which
// accounts the scan will also log in as and adds their time to the estimate.

import { schema } from '@proov/db';
import { isVerified, listLogins, loginExtraSeconds, originOf, previewPlan, siteFetch, siteHeaders } from '@proov/pipeline';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { cleanTarget, memberOf, type ApiContext } from '../context.js';
import { guardedFetch } from '@proov/safety';

export function registerPreviewRoutes(app: FastifyInstance, ctx: ApiContext): void {
  app.post('/api/preview', async (req, reply) => {
    const b = (req.body ?? {}) as { target?: string; maxPages?: number; maxFullPages?: number; lightBrowser?: boolean; logins?: boolean };
    const t = cleanTarget(b.target, { localFiles: ctx.cfg.LOCAL_DEV_TRUST_TARGETS });
    if ('error' in t) return reply.code(400).send(t);
    // A protected site is previewed with its access settings (bypass header, staging password).
    const { origin: siteOrigin, isFile: targetIsFile } = originOf(t.target);
    const orgId = memberOf(req).orgId;
    const [site] = targetIsFile ? [] : await ctx.db.select({ id: schema.projects.id }).from(schema.projects).where(and(eq(schema.projects.orgId, orgId), eq(schema.projects.origin, siteOrigin))).limit(1);
    const headers = site ? await siteHeaders(ctx.db, ctx.vaultKey, site.id).catch(() => ({})) : {};
    const preview = await previewPlan(t.target, {
      fetchImpl: siteFetch(headers, t.target, guardedFetch({ allowPrivate: ctx.cfg.LOCAL_DEV_TRUST_TARGETS })),
      maxPages: Math.min(Math.max(1, Number(b.maxPages ?? ctx.cfg.SCAN_MAX_PAGES)), 500),
      maxFullPages: Math.min(Math.max(0, Number(b.maxFullPages ?? ctx.cfg.SCAN_MAX_FULL_PAGES)), 50),
      trustTargets: ctx.cfg.LOCAL_DEV_TRUST_TARGETS,
      userAgent: ctx.cfg.SCANNER_USER_AGENT,
      lightBrowser: b.lightBrowser !== false,
    });
    if (!preview.ok || b.logins === false) return preview;
    const { origin, isFile } = originOf(t.target);
    if (isFile) return preview;
    const [project] = await ctx.db.select({ id: schema.projects.id }).from(schema.projects).where(and(eq(schema.projects.orgId, orgId), eq(schema.projects.origin, origin))).limit(1);
    if (!project || !(ctx.cfg.LOCAL_DEV_TRUST_TARGETS || (await isVerified(ctx.db, project.id)))) return preview;
    const roles = (await listLogins(ctx.db, project.id)).map((l) => l.role);
    if (!roles.length) return preview;
    const extraSeconds = roles.length * loginExtraSeconds(preview.estimateSeconds);
    return { ...preview, estimateSeconds: preview.estimateSeconds + extraSeconds, logins: { roles, extraSeconds } };
  });
}

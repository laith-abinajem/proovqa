// "Proov missed this" (02 § Experience library, the missed set): a bug the team found on their
// site that a scan did not report. Kept in the organization's own rows (row-level security) and
// never shared as text; once the AI step exists, each is abstracted into a pattern with the
// founder's approval.
//   POST   /api/scans/:id/missed {description, pageUrl?}   report one, from the scan it escaped
//   GET    /api/missed                                    this organization's reports, newest first
//   DELETE /api/missed/:id

import { schema } from '@proov/db';
import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { isUuid, memberOf, orgScan, type ApiContext } from '../context.js';

export const MISSED_TEXT = { min: 10, max: 2000 };

/** Why a report cannot be saved, or null. */
export function missedProblem(description: string, pageUrl: string): string | null {
  if (description.length < MISSED_TEXT.min) return 'describe what was wrong in a sentence or two';
  if (description.length > MISSED_TEXT.max) return `keep it under ${MISSED_TEXT.max} characters`;
  if (pageUrl) {
    try {
      const u = new URL(pageUrl);
      if (!/^https?:$/.test(u.protocol) || pageUrl.length > 500) return 'the page must be a web address (http or https)';
    } catch {
      return 'the page must be a web address (http or https)';
    }
  }
  return null;
}

export function registerMissedRoutes(app: FastifyInstance, ctx: ApiContext): void {
  app.post('/api/scans/:id/missed', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const scan = await orgScan(ctx, req, id);
    if (!scan) return reply.code(404).send({ error: 'scan not found' });
    const b = (req.body ?? {}) as { description?: unknown; pageUrl?: unknown };
    const description = typeof b.description === 'string' ? b.description.trim() : '';
    const pageUrl = typeof b.pageUrl === 'string' ? b.pageUrl.trim() : '';
    const problem = missedProblem(description, pageUrl);
    if (problem) return reply.code(400).send({ error: problem });
    const m = memberOf(req);
    const [row] = await ctx.db
      .insert(schema.missedReports)
      .values({ orgId: m.orgId, scanId: id, description, ...(pageUrl ? { pageUrl } : {}), ...(m.userId ? { createdBy: m.userId } : {}) })
      .returning({ id: schema.missedReports.id, createdAt: schema.missedReports.createdAt });
    await ctx.db.insert(schema.auditLog).values({ orgId: m.orgId, actorType: 'user', actorId: m.userId ?? 'api-key', action: 'missed.report', target: row!.id, meta: { scanId: id } });
    return row;
  });

  app.get('/api/missed', async (req) => {
    const M = schema.missedReports;
    return ctx.db
      .select({ id: M.id, description: M.description, pageUrl: M.pageUrl, createdAt: M.createdAt, scanId: M.scanId, site: schema.scans.target })
      .from(M)
      .leftJoin(schema.scans, eq(schema.scans.id, M.scanId))
      .where(eq(M.orgId, memberOf(req).orgId))
      .orderBy(desc(M.createdAt))
      .limit(200);
  });

  app.delete('/api/missed/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const gone = await ctx.db
      .delete(schema.missedReports)
      .where(and(eq(schema.missedReports.id, id), eq(schema.missedReports.orgId, memberOf(req).orgId)))
      .returning({ id: schema.missedReports.id });
    if (!gone.length) return reply.code(404).send({ error: 'not found' });
    return { ok: true };
  });
}

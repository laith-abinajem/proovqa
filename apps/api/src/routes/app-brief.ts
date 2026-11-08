// What a site's app is for, as Proov understood it, and the owner's correction of it.
//   GET    /api/projects/:id/app-brief            the brief (Proov's or the owner's), or null
//   PUT    /api/projects/:id/app-brief {purpose, kinds, things, flows}   the owner's own words, which Proov never writes over
//   DELETE /api/projects/:id/app-brief            no brief until Proov reads the app at its next scan

import { clearBrief, ownerBrief, setOwnerBrief, storedBrief } from '@proov/pipeline';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { auditUser, orgSite, type ApiContext } from '../context.js';

export function registerAppBriefRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const id = (req: FastifyRequest) => (req.params as { id: string }).id;

  app.get('/api/projects/:id/app-brief', async (req, reply) => {
    const p = await orgSite(ctx, req, id(req), reply);
    if (!p) return reply;
    return { brief: await storedBrief(ctx.db, p.id) };
  });

  app.put('/api/projects/:id/app-brief', async (req, reply) => {
    const p = await orgSite(ctx, req, id(req), reply);
    if (!p) return reply;
    const brief = ownerBrief((req.body ?? {}) as Record<string, unknown>);
    if ('error' in brief) return reply.code(400).send(brief);
    await setOwnerBrief(ctx.db, p.id, brief);
    await auditUser(ctx, req, 'app-brief.set', p.id);
    return { brief };
  });

  app.delete('/api/projects/:id/app-brief', async (req, reply) => {
    const p = await orgSite(ctx, req, id(req), reply);
    if (!p) return reply;
    await clearBrief(ctx.db, p.id);
    await auditUser(ctx, req, 'app-brief.clear', p.id);
    return { ok: true };
  });
}

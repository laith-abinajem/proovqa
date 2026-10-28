// Plan preview: discover pages and show what a scan would test, before running it.
//   POST /api/preview {target, maxPages?, maxFullPages?, lightBrowser?}

import { previewPlan } from '@proov/pipeline';
import type { FastifyInstance } from 'fastify';
import { cleanTarget, type ApiContext } from '../context.js';

export function registerPreviewRoutes(app: FastifyInstance, ctx: ApiContext): void {
  app.post('/api/preview', async (req, reply) => {
    const b = (req.body ?? {}) as { target?: string; maxPages?: number; maxFullPages?: number; lightBrowser?: boolean };
    const t = cleanTarget(b.target);
    if ('error' in t) return reply.code(400).send(t);
    return previewPlan(t.target, {
      maxPages: Math.min(Math.max(1, Number(b.maxPages ?? ctx.cfg.SCAN_MAX_PAGES)), 500),
      maxFullPages: Math.min(Math.max(0, Number(b.maxFullPages ?? ctx.cfg.SCAN_MAX_FULL_PAGES)), 50),
      trustTargets: ctx.cfg.LOCAL_DEV_TRUST_TARGETS,
      userAgent: ctx.cfg.SCANNER_USER_AGENT,
      lightBrowser: b.lightBrowser !== false,
    });
  });
}

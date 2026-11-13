// Lessons Proov learned from scans, for every customer: only a founder (FOUNDER_EMAILS) reads
// them and settles the ones the AI was unsure about. A report lists the ones that fit its site.

import { isFounder } from '@proov/config';
import { schema } from '@proov/db';
import { desc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { memberOf, type ApiContext } from '../context.js';

const LESSON_ID = /^[a-z0-9-]{1,64}$/;

/** The founder's user id when the caller is a founder, else null; an API key is never a founder. */
async function founderId(ctx: ApiContext, req: FastifyRequest): Promise<string | null> {
  const { userId } = memberOf(req);
  if (!userId) return null;
  const [u] = await ctx.systemDb.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId));
  return isFounder(ctx.cfg, u?.email) ? userId : null;
}

export function registerLessonRoutes(app: FastifyInstance, ctx: ApiContext): void {
  app.get('/api/lessons', async (req, reply) => {
    if (!(await founderId(ctx, req))) return reply.code(403).send({ error: 'only a Proov founder reads the learned lessons' });
    const L = schema.learnedLessons;
    const rows = await ctx.db
      .select({ id: L.id, lesson: L.lesson, status: L.status, seen: L.seen })
      .from(L)
      .where(inArray(L.status, ['accepted', 'pending']))
      .orderBy(desc(L.seen), desc(L.lastSeenAt))
      .limit(500);
    const text = (l: Record<string, unknown>, k: string): string => (typeof l[k] === 'string' ? (l[k] as string) : '');
    return {
      lessons: rows.map((r) => ({
        id: r.id,
        status: r.status,
        seen: r.seen,
        title: text(r.lesson, 'title'),
        area: text(r.lesson, 'area'),
        severity: text(r.lesson, 'severity'),
        symptom: text(r.lesson, 'symptom'),
        how: text(r.lesson, 'catch'),
        proov: text(r.lesson, 'proov'),
      })),
    };
  });

  app.post('/api/lessons/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!LESSON_ID.test(id)) return reply.code(400).send({ error: 'bad id' });
    const founder = await founderId(ctx, req);
    if (!founder) return reply.code(403).send({ error: 'only a Proov founder can settle a learned lesson' });
    const status = (req.body as { status?: unknown } | undefined)?.status;
    if (status !== 'accepted' && status !== 'rejected') return reply.code(400).send({ error: 'status must be accepted or rejected' });
    const L = schema.learnedLessons;
    const done = await ctx.systemDb.update(L).set({ status }).where(eq(L.id, id)).returning({ id: L.id });
    if (!done.length) return reply.code(404).send({ error: 'not found' });
    await ctx.db.insert(schema.auditLog).values({ orgId: memberOf(req).orgId, actorType: 'user', actorId: founder, action: `lesson.${status}`, target: id });
    return { ok: true };
  });
}

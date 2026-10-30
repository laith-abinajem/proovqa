// API keys for the CLI, CI and MCP (apps/api/src/context.ts keyMember):
//   GET    /api/keys          the organization's keys (name, first characters, last use — never the key)
//   POST   /api/keys {name}   a new key, shown in this answer only
//   DELETE /api/keys/:id      revoke: the key stops working at once
// Only a signed-in owner or admin manages keys; a key cannot make or revoke keys.

import { schema } from '@proov/db';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newToken, sha256 } from '../auth.js';
import { isUuid, memberOf, type ApiContext } from '../context.js';

export function registerKeyRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const manager = (req: FastifyRequest, reply: FastifyReply) => {
    const m = memberOf(req);
    if (m.via !== 'session') return void reply.code(403).send({ error: 'API keys are made and revoked from the dashboard, not with a key' });
    if (m.role !== 'owner' && m.role !== 'admin') return void reply.code(403).send({ error: 'only an owner or admin manages API keys' });
    return m;
  };

  app.get('/api/keys', async (req) =>
    ctx.db
      .select({ id: schema.apiKeys.id, name: schema.apiKeys.name, prefix: schema.apiKeys.prefix, createdAt: schema.apiKeys.createdAt, lastUsedAt: schema.apiKeys.lastUsedAt, revokedAt: schema.apiKeys.revokedAt })
      .from(schema.apiKeys)
      .where(eq(schema.apiKeys.orgId, memberOf(req).orgId))
      .orderBy(desc(schema.apiKeys.createdAt)),
  );

  app.post('/api/keys', async (req, reply) => {
    const m = manager(req, reply);
    if (!m) return reply;
    const name = String((req.body as { name?: unknown } | null)?.name ?? '').trim().slice(0, 80);
    if (!name) return reply.code(400).send({ error: 'give the key a name, e.g. "GitHub Actions"' });
    const key = `proov_${newToken()}`;
    const [row] = await ctx.db
      .insert(schema.apiKeys)
      .values({ orgId: m.orgId, name, prefix: key.slice(0, 12), keyHash: sha256(key), ...(m.userId ? { createdBy: m.userId } : {}) })
      .returning({ id: schema.apiKeys.id, name: schema.apiKeys.name, prefix: schema.apiKeys.prefix, createdAt: schema.apiKeys.createdAt });
    await ctx.db.insert(schema.auditLog).values({ orgId: m.orgId, actorType: 'user', actorId: m.userId ?? 'unknown', action: 'api-key.create', target: row!.id, meta: { name } });
    return { ...row!, key };
  });

  app.delete('/api/keys/:id', async (req, reply) => {
    const m = manager(req, reply);
    if (!m) return reply;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const [row] = await ctx.db
      .update(schema.apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.apiKeys.id, id), eq(schema.apiKeys.orgId, m.orgId), isNull(schema.apiKeys.revokedAt)))
      .returning({ id: schema.apiKeys.id });
    if (!row) return reply.code(404).send({ error: 'key not found or already revoked' });
    await ctx.db.insert(schema.auditLog).values({ orgId: m.orgId, actorType: 'user', actorId: m.userId ?? 'unknown', action: 'api-key.revoke', target: id });
    return { ok: true };
  });
}

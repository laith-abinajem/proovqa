// Site access: what Proov needs to reach a protected site at all.
//   GET    /api/projects/:id/access                    bypass header (+ value, for the owner's firewall rule), staging username
//   POST   /api/projects/:id/access/bypass             make a new bypass secret (the old one stops working)
//   DELETE /api/projects/:id/access/bypass
//   PUT    /api/projects/:id/access/basic-auth {username, password}   staging password (HTTP basic auth)
//   DELETE /api/projects/:id/access/basic-auth
//   PUT    /api/projects/:id/access/api-token {token}   a bearer token for testing an API with no pages
//   DELETE /api/projects/:id/access/api-token
//   PUT    /api/projects/:id/access/test-phone {phone}  the owner's own number, for forms that take only a local one
//   DELETE /api/projects/:id/access/test-phone
// Secrets are sealed; the staging password and the API token never come back. The bypass value is shown because
// the owner has to paste it into the firewall rule — it only opens the firewall to requests that
// carry it, and Proov sends it to the site's own hosts only.

import { phoneTail } from '@proov/browser';
import { schema } from '@proov/db';
import { clearApiToken, clearBasicAuth, clearBypass, clearTestPhone, getSiteAccess, rotateBypass, setApiToken, setBasicAuth, setTestPhone } from '@proov/pipeline';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type ApiContext, auditUser, isUuid, memberOf, orgProject, orgSite } from '../context.js';

export function registerAccessRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const site = (req: FastifyRequest, id: string, reply: FastifyReply) => orgSite(ctx, req, id, reply);

  app.get('/api/projects/:id/access', async (req, reply) => {
    const p = await site(req, (req.params as { id: string }).id, reply);
    if (!p) return reply;
    return getSiteAccess(ctx.db, ctx.vaultKey, p.id);
  });

  app.post('/api/projects/:id/access/bypass', async (req, reply) => {
    const p = await site(req, (req.params as { id: string }).id, reply);
    if (!p) return reply;
    const out = await rotateBypass(ctx.db, ctx.vaultKey, p.id);
    await auditUser(ctx, req, 'access.bypass.rotate', p.id);
    return out;
  });

  app.delete('/api/projects/:id/access/bypass', async (req, reply) => {
    const p = await site(req, (req.params as { id: string }).id, reply);
    if (!p) return reply;
    await clearBypass(ctx.db, p.id);
    await auditUser(ctx, req, 'access.bypass.remove', p.id);
    return { ok: true };
  });

  app.put('/api/projects/:id/access/basic-auth', async (req, reply) => {
    const p = await site(req, (req.params as { id: string }).id, reply);
    if (!p) return reply;
    const b = (req.body ?? {}) as { username?: string; password?: string };
    const username = String(b.username ?? '').trim();
    const password = typeof b.password === 'string' ? b.password : '';
    if (!username || username.length > 200 || username.includes(':')) return reply.code(400).send({ error: 'enter the staging username (without ":")' });
    if (!password || password.length > 500) return reply.code(400).send({ error: 'enter the staging password' });
    await setBasicAuth(ctx.db, ctx.vaultKey, p.id, username, password);
    await auditUser(ctx, req, 'access.basic-auth.set', p.id);
    return { ok: true };
  });

  app.delete('/api/projects/:id/access/basic-auth', async (req, reply) => {
    const p = await site(req, (req.params as { id: string }).id, reply);
    if (!p) return reply;
    await clearBasicAuth(ctx.db, p.id);
    await auditUser(ctx, req, 'access.basic-auth.remove', p.id);
    return { ok: true };
  });

  app.put('/api/projects/:id/access/api-token', async (req, reply) => {
    const p = await site(req, (req.params as { id: string }).id, reply);
    if (!p) return reply;
    const token = String((req.body as { token?: unknown } | null)?.token ?? '').trim().replace(/^bearer\s+/i, '');
    if (token.length < 8 || token.length > 4000 || /\s/.test(token)) return reply.code(400).send({ error: 'enter the API token, on one line' });
    await setApiToken(ctx.db, ctx.vaultKey, p.id, token);
    await auditUser(ctx, req, 'access.api-token.set', p.id);
    return { ok: true };
  });

  app.delete('/api/projects/:id/access/api-token', async (req, reply) => {
    const p = await site(req, (req.params as { id: string }).id, reply);
    if (!p) return reply;
    await clearApiToken(ctx.db, p.id);
    await auditUser(ctx, req, 'access.api-token.remove', p.id);
    return { ok: true };
  });

  app.put('/api/projects/:id/access/test-phone', async (req, reply) => {
    const p = await site(req, (req.params as { id: string }).id, reply);
    if (!p) return reply;
    const phone = String((req.body as { phone?: unknown } | null)?.phone ?? '').trim();
    const digits = phone.replace(/\D/g, '').replace(/^0+/, '');
    if (!/^\+?[0-9][0-9\s-]*$/.test(phone) || !phoneTail(phone) || digits.length > 15) return reply.code(400).send({ error: 'enter a phone number: 7 to 15 digits' });
    await setTestPhone(ctx.db, ctx.vaultKey, p.id, phone);
    await auditUser(ctx, req, 'access.test-phone.set', p.id);
    return { ok: true };
  });

  app.delete('/api/projects/:id/access/test-phone', async (req, reply) => {
    const p = await site(req, (req.params as { id: string }).id, reply);
    if (!p) return reply;
    await clearTestPhone(ctx.db, p.id);
    await auditUser(ctx, req, 'access.test-phone.remove', p.id);
    return { ok: true };
  });
}

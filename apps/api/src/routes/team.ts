// The team of an organization (04 § Accounts E):
//   GET    /api/team                       members and open invitations
//   POST   /api/team/invites {email, role}  an emailed invitation (7 days, once, for that address)
//   DELETE /api/team/invites/:id            cancel it
//   PATCH  /api/team/members/:userId {role}
//   DELETE /api/team/members/:userId        remove someone (their sessions here end at once)
// Accepting, switching organization and leaving are the person's own: routes/auth.ts.
// Only a signed-in owner or admin manages the team; an API key never does.

import { schema } from '@proov/db';
import type { Notifier } from '@proov/notify';
import { and, count, eq, gt, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isEmail, newToken, sha256 } from '../auth.js';
import { isUuid, memberOf, NEEDS_OWNER, orgLocked, ownersOf, revokeWhatTheyMade, type ApiContext, type Member, type Role } from '../context.js';

export const INVITE_DAYS = 7;
/** Invitations one organization may send in a day: nobody can mail strangers through us. */
export const INVITES_PER_DAY = 20;
const ROLES: Role[] = ['owner', 'admin', 'member', 'viewer'];

/** Why `actor` may not give `target` the role `to` (or remove them), or null when it may.
 *  Owners manage everyone; admins manage admins, members and viewers, never an owner, and never
 *  make one; members and viewers manage no one. */
export function refusal(actor: Role, target: Role | null, to: Role | 'removed'): string | null {
  if (actor === 'owner') return null;
  if (actor !== 'admin') return 'only an owner or admin manages the team';
  if (target === 'owner') return 'only an owner can change or remove an owner';
  if (to === 'owner') return 'only an owner can make someone an owner';
  return null;
}

export function registerTeamRoutes(app: FastifyInstance, ctx: ApiContext, alerts: Notifier): void {
  const { db, cfg } = ctx;
  const base = cfg.PUBLIC_BASE_URL.replace(/\/+$/, '');

  const manager = (req: FastifyRequest, reply: FastifyReply): Member | undefined => {
    const m = memberOf(req);
    if (m.via !== 'session') return void reply.code(403).send({ error: 'the team is managed from the dashboard, not with an API key' });
    return m;
  };
  const audit = (m: Member, action: string, target: string, meta?: Record<string, unknown>) =>
    db.insert(schema.auditLog).values({ orgId: m.orgId, actorType: 'user', actorId: m.userId ?? 'unknown', action, target, ...(meta ? { meta } : {}) });
  const MANAGES: Role[] = ['owner', 'admin'];

  app.get('/api/team', async (req) => {
    const { orgId } = memberOf(req);
    const members = await db
      .select({ userId: schema.users.id, email: schema.users.email, name: schema.users.name, role: schema.memberships.role, joinedAt: schema.memberships.createdAt })
      .from(schema.memberships)
      .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
      .where(eq(schema.memberships.orgId, orgId))
      .orderBy(schema.memberships.createdAt);
    const invites = await db
      .select({ id: schema.invites.id, email: schema.invites.email, role: schema.invites.role, expiresAt: schema.invites.expiresAt, createdAt: schema.invites.createdAt })
      .from(schema.invites)
      .where(and(eq(schema.invites.orgId, orgId), isNull(schema.invites.acceptedAt), isNull(schema.invites.cancelledAt), gt(schema.invites.expiresAt, new Date())))
      .orderBy(schema.invites.createdAt);
    return { members, invites };
  });

  app.post('/api/team/invites', async (req, reply) => {
    const m = manager(req, reply);
    if (!m) return reply;
    const b = (req.body ?? {}) as { email?: unknown; role?: unknown };
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    const role = ROLES.find((r) => r === b.role);
    if (!isEmail(email)) return reply.code(400).send({ error: 'enter a valid email address' });
    if (!role) return reply.code(400).send({ error: 'choose a role: owner, admin, member or viewer' });
    const no = refusal(m.role, null, role);
    if (no) return reply.code(403).send({ error: no });
    const [already] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .innerJoin(schema.memberships, and(eq(schema.memberships.userId, schema.users.id), eq(schema.memberships.orgId, m.orgId)))
      .where(eq(schema.users.email, email));
    if (already) return reply.code(409).send({ error: `${email} is already in the team` });
    const [today] = await db
      .select({ n: count() })
      .from(schema.invites)
      .where(and(eq(schema.invites.orgId, m.orgId), gt(schema.invites.createdAt, sql`now() - interval '1 day'`)));
    if ((today?.n ?? 0) >= INVITES_PER_DAY) return reply.code(429).send({ error: `at most ${INVITES_PER_DAY} invitations a day — try again tomorrow` });

    // A new invitation replaces an open one for the same address.
    await db
      .update(schema.invites)
      .set({ cancelledAt: new Date() })
      .where(and(eq(schema.invites.orgId, m.orgId), eq(schema.invites.email, email), isNull(schema.invites.acceptedAt), isNull(schema.invites.cancelledAt)));
    const token = newToken();
    const [row] = await db
      .insert(schema.invites)
      .values({ orgId: m.orgId, email, role, tokenHash: sha256(token), ...(m.userId ? { invitedBy: m.userId } : {}), expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) })
      .returning({ id: schema.invites.id, email: schema.invites.email, role: schema.invites.role, expiresAt: schema.invites.expiresAt });
    const [org] = await db.select({ name: schema.organizations.name }).from(schema.organizations).where(eq(schema.organizations.id, m.orgId));
    const [from] = m.userId ? await db.select({ email: schema.users.email, name: schema.users.name }).from(schema.users).where(eq(schema.users.id, m.userId)) : [];
    await alerts.email({
      to: email,
      subject: `Join ${org?.name ?? 'a team'} on Proov`,
      text: `${from?.name ?? from?.email ?? 'Someone'} invited you to ${org?.name ?? 'their team'} on Proov as ${role}.\n\nOpen this link to join:\n\n${base}/#/join?token=${token}\n\nIt works for ${INVITE_DAYS} days and once. If you did not expect it, ignore this email.`,
    });
    await audit(m, 'team.invite', row!.id, { email, role });
    return row;
  });

  app.delete('/api/team/invites/:id', async (req, reply) => {
    const m = manager(req, reply);
    if (!m) return reply;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const [inv] = await db.select({ role: schema.invites.role }).from(schema.invites).where(and(eq(schema.invites.id, id), eq(schema.invites.orgId, m.orgId)));
    if (!inv) return reply.code(404).send({ error: 'invitation not found' });
    const no = refusal(m.role, null, inv.role);
    if (no) return reply.code(403).send({ error: no });
    await db.update(schema.invites).set({ cancelledAt: new Date() }).where(and(eq(schema.invites.id, id), isNull(schema.invites.acceptedAt)));
    await audit(m, 'team.invite-cancel', id);
    return { ok: true };
  });

  app.patch('/api/team/members/:userId', async (req, reply) => {
    const m = manager(req, reply);
    if (!m) return reply;
    const { userId } = req.params as { userId: string };
    if (!isUuid(userId)) return reply.code(400).send({ error: 'bad id' });
    const to = ROLES.find((r) => r === (req.body as { role?: unknown } | null)?.role);
    if (!to) return reply.code(400).send({ error: 'choose a role: owner, admin, member or viewer' });
    const out = await orgLocked(db, m.orgId, async (tx) => {
      const [target] = await tx.select({ role: schema.memberships.role }).from(schema.memberships).where(and(eq(schema.memberships.orgId, m.orgId), eq(schema.memberships.userId, userId)));
      if (!target) return { code: 404, error: 'not in this team' };
      const no = refusal(m.role, target.role, to);
      if (no) return { code: 403, error: no };
      if (target.role === 'owner' && to !== 'owner' && (await ownersOf(tx, m.orgId)) <= 1) return { code: 409, error: NEEDS_OWNER };
      await tx.update(schema.memberships).set({ role: to }).where(and(eq(schema.memberships.orgId, m.orgId), eq(schema.memberships.userId, userId)));
      if (MANAGES.includes(target.role) && !MANAGES.includes(to)) await revokeWhatTheyMade(tx, m.orgId, userId);
      return { from: target.role };
    });
    if ('code' in out) return reply.code(out.code).send({ error: out.error });
    await audit(m, 'team.role', userId, { from: out.from, to });
    return { ok: true };
  });

  app.delete('/api/team/members/:userId', async (req, reply) => {
    const m = manager(req, reply);
    if (!m) return reply;
    const { userId } = req.params as { userId: string };
    if (!isUuid(userId)) return reply.code(400).send({ error: 'bad id' });
    if (userId === m.userId) return reply.code(400).send({ error: 'to leave the team, use Leave' });
    const out = await orgLocked(db, m.orgId, async (tx) => {
      const [target] = await tx.select({ role: schema.memberships.role }).from(schema.memberships).where(and(eq(schema.memberships.orgId, m.orgId), eq(schema.memberships.userId, userId)));
      if (!target) return { code: 404, error: 'not in this team' };
      const no = refusal(m.role, target.role, 'removed');
      if (no) return { code: 403, error: no };
      if (target.role === 'owner' && (await ownersOf(tx, m.orgId)) <= 1) return { code: 409, error: NEEDS_OWNER };
      await tx.delete(schema.memberships).where(and(eq(schema.memberships.orgId, m.orgId), eq(schema.memberships.userId, userId)));
      // Their sessions, API keys and open invitations here end now; the rest of their account is theirs.
      await tx.delete(schema.sessions).where(and(eq(schema.sessions.orgId, m.orgId), eq(schema.sessions.userId, userId)));
      await revokeWhatTheyMade(tx, m.orgId, userId);
      return { role: target.role };
    });
    if ('code' in out) return reply.code(out.code).send({ error: out.error });
    await audit(m, 'team.remove', userId, { role: out.role });
    return { ok: true };
  });
}

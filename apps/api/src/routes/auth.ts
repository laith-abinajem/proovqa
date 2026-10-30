// Proov's own accounts (apps/api/src/auth.ts):
//   POST /api/auth/signup {email, password, name?, company?}  account + organization; a link to verify the email
//   GET  /api/auth/verify?token=                              verifies, signs in, opens the dashboard
//   POST /api/auth/signin {email, password}                   session cookie (5 wrong passwords lock the address for 15 minutes)
//   POST /api/auth/signout
//   GET  /api/auth/me                                         who is signed in, in which organization
//   POST /api/auth/forgot {email}                             a link to set a new password (always answers the same)
//   POST /api/auth/reset {token, password}                    new password; every other session ends
//   GET  /api/auth/invite?token=                              an invitation: organization, address, role
//   POST /api/auth/join {token, password, name?}              a new account through an invitation
//   POST /api/auth/accept {token}                             a signed-in person joins (same address only)
//   POST /api/auth/switch {orgId}                             work in another of one's organizations
//   POST /api/auth/leave                                      leave the current organization
// Answers never say whether an address has an account (an invitation's own link may: it went to it).
// accept, switch and leave are the person's own, so a viewer may use them (app.ts PERSONAL_ROUTES).

import { schema } from '@proov/db';
import type { Notifier } from '@proov/notify';
import { and, count, eq, gt, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  checkPassword,
  hashPassword,
  isEmail,
  newToken,
  PASSWORD_MIN,
  readCookie,
  SESSION_COOKIE,
  SESSION_DAYS,
  sessionCookie,
  sha256,
  SIGN_IN_FAILURES,
  SIGN_IN_LOCK_MINUTES,
} from '../auth.js';
import { isUuid, memberOf, sessionMember, type ApiContext } from '../context.js';

const LINK_HOURS = { verify: 24, reset: 1 } as const;
/** Sign-in attempts per address of the requester in ten minutes, whatever the email. */
const PER_IP = 30;
const perIp = new Map<string, { n: number; since: number }>();

function ipAllowed(ip: string): boolean {
  const now = Date.now();
  const e = perIp.get(ip);
  if (!e || now - e.since > 600_000) {
    perIp.set(ip, { n: 1, since: now });
    return true;
  }
  e.n++;
  return e.n <= PER_IP;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export function registerAuthRoutes(app: FastifyInstance, ctx: ApiContext, alerts: Notifier): void {
  const { db, cfg } = ctx;
  const secure = cfg.PUBLIC_BASE_URL.startsWith('https://');
  const base = cfg.PUBLIC_BASE_URL.replace(/\/+$/, '');

  async function emailLink(userId: string, to: string, purpose: 'verify' | 'reset'): Promise<void> {
    const token = newToken();
    await db.insert(schema.emailTokens).values({ userId, purpose, tokenHash: sha256(token), expiresAt: new Date(Date.now() + LINK_HOURS[purpose] * 3_600_000) });
    const link = purpose === 'verify' ? `${base}/api/auth/verify?token=${token}` : `${base}/#/reset?token=${token}`;
    await alerts.email(
      purpose === 'verify'
        ? { to, subject: 'Confirm your email for Proov', text: `Open this link to confirm your email and sign in to Proov:\n\n${link}\n\nIt works for ${LINK_HOURS.verify} hours. If you did not sign up, ignore this email.` }
        : { to, subject: 'Set a new Proov password', text: `Open this link to set a new password:\n\n${link}\n\nIt works for ${LINK_HOURS.reset} hour and once. If you did not ask for it, ignore this email — your password stays as it is.` },
    );
  }

  /** A session in `orgId`, or in the person's first organization. Someone who left every team
   *  gets a new organization of their own, as at sign-up. */
  async function startSession(reply: FastifyReply, userId: string, orgId?: string): Promise<void> {
    let org = orgId;
    if (!org) {
      const [m] = await db.select({ orgId: schema.memberships.orgId }).from(schema.memberships).where(eq(schema.memberships.userId, userId)).orderBy(schema.memberships.createdAt).limit(1);
      org = m?.orgId;
    }
    if (!org) {
      const [u] = await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId));
      org = (await db.insert(schema.organizations).values({ name: u!.email.split('@')[1]! }).returning({ id: schema.organizations.id }))[0]!.id;
      await db.insert(schema.memberships).values({ orgId: org, userId, role: 'owner' });
    }
    const token = newToken();
    await db.insert(schema.sessions).values({ userId, orgId: org, tokenHash: sha256(token), expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) });
    reply.header('set-cookie', sessionCookie(token, secure));
  }

  /** An open invitation (not used, cancelled or expired) by its link's token. */
  async function openInvite(token: string) {
    if (!token) return null;
    const [row] = await db
      .select({ id: schema.invites.id, orgId: schema.invites.orgId, email: schema.invites.email, role: schema.invites.role, org: schema.organizations.name })
      .from(schema.invites)
      .innerJoin(schema.organizations, eq(schema.organizations.id, schema.invites.orgId))
      .where(and(eq(schema.invites.tokenHash, sha256(token)), isNull(schema.invites.acceptedAt), isNull(schema.invites.cancelledAt), gt(schema.invites.expiresAt, new Date())));
    return row ?? null;
  }

  /** Uses the invitation up (once, even with two tries at the same moment) and adds the person. */
  async function acceptInvite(inv: { id: string; orgId: string; role: 'owner' | 'admin' | 'member' | 'viewer' }, userId: string): Promise<boolean> {
    const [used] = await db.update(schema.invites).set({ acceptedAt: new Date() }).where(and(eq(schema.invites.id, inv.id), isNull(schema.invites.acceptedAt))).returning({ id: schema.invites.id });
    if (!used) return false;
    await db.insert(schema.memberships).values({ orgId: inv.orgId, userId, role: inv.role }).onConflictDoNothing();
    await db.insert(schema.auditLog).values({ orgId: inv.orgId, actorType: 'user', actorId: userId, action: 'team.join', target: inv.id, meta: { role: inv.role } });
    return true;
  }
  const EXPIRED_INVITE = 'this invitation has expired, was cancelled or was already used — ask for a new one';

  /** A one-time link's user, or null (unknown, used or expired); the link is used up here. */
  async function useLink(token: string, purpose: 'verify' | 'reset'): Promise<string | null> {
    if (!token) return null;
    const [row] = await db
      .update(schema.emailTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(schema.emailTokens.tokenHash, sha256(token)), eq(schema.emailTokens.purpose, purpose), isNull(schema.emailTokens.usedAt), gt(schema.emailTokens.expiresAt, new Date())))
      .returning({ userId: schema.emailTokens.userId });
    return row?.userId ?? null;
  }

  app.post('/api/auth/signup', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const email = str(b['email']).toLowerCase();
    const password = typeof b['password'] === 'string' ? b['password'] : '';
    if (!isEmail(email)) return reply.code(400).send({ error: 'enter a valid email address' });
    if (password.length < PASSWORD_MIN || password.length > 200) return reply.code(400).send({ error: `choose a password of at least ${PASSWORD_MIN} characters` });
    if (!ipAllowed(req.ip)) return reply.code(429).send({ error: 'too many attempts from this address — try again in a few minutes' });

    const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email));
    if (existing) {
      // Same answer as a new account; the owner of the address learns what happened by email.
      if (existing.emailVerifiedAt) await alerts.email({ to: email, subject: 'You already have a Proov account', text: `Someone tried to sign up to Proov with this email. You already have an account: sign in at ${base}, or set a new password from the sign-in page.` });
      else await emailLink(existing.id, email, 'verify');
      return { ok: true, next: 'verify' };
    }

    const passwordHash = await hashPassword(password);
    const name = str(b['name']).slice(0, 120) || null;
    const company = str(b['company']).slice(0, 120);
    await db.transaction(async (tx) => {
      // The first account on an installation owns the workspace that already holds its scans
      // (Proov's own, plan "internal": packages/pipeline/src/project.ts).
      const [anyone] = await tx.select({ n: count() }).from(schema.users);
      const [local] =
        anyone && anyone.n === 0
          ? await tx.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.plan, 'internal')).orderBy(schema.organizations.createdAt).limit(1)
          : [];
      const orgId = local?.id ?? (await tx.insert(schema.organizations).values({ name: company || email.split('@')[1]! }).returning({ id: schema.organizations.id }))[0]!.id;
      const [user] = await tx.insert(schema.users).values({ email, name, passwordHash }).returning({ id: schema.users.id });
      await tx.insert(schema.memberships).values({ orgId, userId: user!.id, role: 'owner' });
      await tx.insert(schema.auditLog).values({ orgId, actorType: 'user', actorId: user!.id, action: 'account.signup', target: user!.id });
    });
    const [user] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
    await emailLink(user!.id, email, 'verify');
    return { ok: true, next: 'verify' };
  });

  app.get('/api/auth/verify', async (req, reply) => {
    const userId = await useLink(str((req.query as { token?: unknown }).token), 'verify');
    if (!userId) return reply.redirect('/#/signin?link=expired');
    await db.update(schema.users).set({ emailVerifiedAt: new Date() }).where(eq(schema.users.id, userId));
    await startSession(reply, userId);
    return reply.redirect('/#/');
  });

  app.post('/api/auth/signin', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const email = str(b['email']).toLowerCase();
    const password = typeof b['password'] === 'string' ? b['password'] : '';
    if (!ipAllowed(req.ip)) return reply.code(429).send({ error: 'too many attempts from this address — try again in a few minutes' });
    const [limit] = await db.select().from(schema.signInLimits).where(eq(schema.signInLimits.key, email));
    if (limit?.lockedUntil && limit.lockedUntil > new Date()) {
      const minutes = Math.ceil((limit.lockedUntil.getTime() - Date.now()) / 60_000);
      return reply.code(429).send({ error: `too many wrong passwords — try again in ${minutes} minute(s), or set a new password` });
    }
    const [user] = email ? await db.select().from(schema.users).where(eq(schema.users.email, email)) : [];
    const ok = await checkPassword(password, user?.passwordHash ?? null);
    if (!ok || !user) {
      const failures = (limit?.failures ?? 0) + 1;
      const lock = failures >= SIGN_IN_FAILURES;
      await db
        .insert(schema.signInLimits)
        .values({ key: email, failures: lock ? 0 : failures, lockedUntil: lock ? new Date(Date.now() + SIGN_IN_LOCK_MINUTES * 60_000) : null })
        .onConflictDoUpdate({ target: schema.signInLimits.key, set: { failures: lock ? 0 : failures, lockedUntil: lock ? new Date(Date.now() + SIGN_IN_LOCK_MINUTES * 60_000) : null, updatedAt: new Date() } });
      return reply.code(401).send({ error: 'wrong email or password' });
    }
    await db.delete(schema.signInLimits).where(eq(schema.signInLimits.key, email));
    if (!user.emailVerifiedAt) {
      await emailLink(user.id, email, 'verify');
      return reply.code(403).send({ error: 'confirm your email first — we sent you a new link', next: 'verify' });
    }
    await startSession(reply, user.id);
    await db.insert(schema.auditLog).values({ actorType: 'user', actorId: user.id, action: 'account.signin', target: user.id });
    return { ok: true };
  });

  app.post('/api/auth/signout', async (req, reply) => {
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    if (token) await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, sha256(token)));
    reply.header('set-cookie', sessionCookie('', secure));
    return { ok: true };
  });

  app.get('/api/auth/me', async (req: FastifyRequest, reply) => {
    const m = await sessionMember(ctx, req);
    if (!m) return reply.code(401).send({ error: 'not signed in' });
    const [user] = await db.select({ id: schema.users.id, email: schema.users.email, name: schema.users.name }).from(schema.users).where(eq(schema.users.id, m.userId!));
    const [org] = await db.select({ id: schema.organizations.id, name: schema.organizations.name, plan: schema.organizations.plan }).from(schema.organizations).where(eq(schema.organizations.id, m.orgId));
    const orgs = await db
      .select({ id: schema.organizations.id, name: schema.organizations.name, role: schema.memberships.role })
      .from(schema.memberships)
      .innerJoin(schema.organizations, eq(schema.organizations.id, schema.memberships.orgId))
      .where(eq(schema.memberships.userId, m.userId!))
      .orderBy(schema.memberships.createdAt);
    return { user, org, role: m.role, orgs };
  });

  app.get('/api/auth/invite', async (req, reply) => {
    const inv = await openInvite(str((req.query as { token?: unknown }).token));
    if (!inv) return reply.code(404).send({ error: EXPIRED_INVITE });
    const [account] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, inv.email));
    return { org: inv.org, email: inv.email, role: inv.role, account: Boolean(account) };
  });

  app.post('/api/auth/join', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const password = typeof b['password'] === 'string' ? b['password'] : '';
    if (password.length < PASSWORD_MIN || password.length > 200) return reply.code(400).send({ error: `choose a password of at least ${PASSWORD_MIN} characters` });
    if (!ipAllowed(req.ip)) return reply.code(429).send({ error: 'too many attempts from this address — try again in a few minutes' });
    const inv = await openInvite(str(b['token']));
    if (!inv) return reply.code(400).send({ error: EXPIRED_INVITE });
    const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, inv.email));
    if (existing) return reply.code(409).send({ error: `${inv.email} already has a Proov account — sign in, then open the link again`, next: 'signin' });
    // The invitation went to this address, so opening it confirms the email.
    const [user] = await db
      .insert(schema.users)
      .values({ email: inv.email, name: str(b['name']).slice(0, 120) || null, passwordHash: await hashPassword(password), emailVerifiedAt: new Date() })
      .onConflictDoNothing()
      .returning({ id: schema.users.id });
    if (!user || !(await acceptInvite(inv, user.id))) return reply.code(400).send({ error: EXPIRED_INVITE });
    await startSession(reply, user.id, inv.orgId);
    return { ok: true };
  });

  app.post('/api/auth/accept', async (req, reply) => {
    const m = memberOf(req);
    if (m.via !== 'session' || !m.userId) return reply.code(403).send({ error: 'invitations are accepted from the dashboard' });
    const inv = await openInvite(str(((req.body ?? {}) as Record<string, unknown>)['token']));
    if (!inv) return reply.code(400).send({ error: EXPIRED_INVITE });
    const [me] = await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, m.userId));
    if (me?.email !== inv.email) return reply.code(403).send({ error: `this invitation was sent to ${inv.email} — sign in with that address to accept it` });
    if (!(await acceptInvite(inv, m.userId))) return reply.code(400).send({ error: EXPIRED_INVITE });
    await db.update(schema.sessions).set({ orgId: inv.orgId }).where(eq(schema.sessions.tokenHash, sha256(readCookie(req.headers.cookie, SESSION_COOKIE) ?? '')));
    return { ok: true, org: inv.org };
  });

  app.post('/api/auth/switch', async (req, reply) => {
    const m = memberOf(req);
    if (m.via !== 'session' || !m.userId) return reply.code(403).send({ error: 'organizations are switched in the dashboard' });
    const orgId = str(((req.body ?? {}) as Record<string, unknown>)['orgId']);
    const [member] = isUuid(orgId)
      ? await db.select({ id: schema.memberships.id }).from(schema.memberships).where(and(eq(schema.memberships.userId, m.userId), eq(schema.memberships.orgId, orgId)))
      : [];
    if (!member) return reply.code(404).send({ error: 'not one of your organizations' });
    await db.update(schema.sessions).set({ orgId }).where(eq(schema.sessions.tokenHash, sha256(readCookie(req.headers.cookie, SESSION_COOKIE) ?? '')));
    return { ok: true };
  });

  app.post('/api/auth/leave', async (req, reply) => {
    const m = memberOf(req);
    if (m.via !== 'session' || !m.userId) return reply.code(403).send({ error: 'a team is left from the dashboard' });
    if (m.role === 'owner') {
      const [o] = await db.select({ n: count() }).from(schema.memberships).where(and(eq(schema.memberships.orgId, m.orgId), eq(schema.memberships.role, 'owner')));
      if ((o?.n ?? 0) <= 1) return reply.code(409).send({ error: 'the team needs an owner — make someone else owner first' });
    }
    await db.delete(schema.memberships).where(and(eq(schema.memberships.orgId, m.orgId), eq(schema.memberships.userId, m.userId)));
    await db.delete(schema.sessions).where(and(eq(schema.sessions.orgId, m.orgId), eq(schema.sessions.userId, m.userId)));
    await db.insert(schema.auditLog).values({ orgId: m.orgId, actorType: 'user', actorId: m.userId, action: 'team.leave', target: m.userId });
    // Carry on in another of their organizations (a new one of their own if this was the last).
    await startSession(reply, m.userId);
    return { ok: true };
  });

  app.post('/api/auth/forgot', async (req, reply) => {
    const email = str(((req.body ?? {}) as Record<string, unknown>)['email']).toLowerCase();
    if (!ipAllowed(req.ip)) return reply.code(429).send({ error: 'too many attempts from this address — try again in a few minutes' });
    const [user] = isEmail(email) ? await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)) : [];
    if (user) {
      // At most three links an hour per account: nobody can flood an inbox through us.
      const [recent] = await db
        .select({ n: count() })
        .from(schema.emailTokens)
        .where(and(eq(schema.emailTokens.userId, user.id), eq(schema.emailTokens.purpose, 'reset'), gt(schema.emailTokens.createdAt, sql`now() - interval '1 hour'`)));
      if ((recent?.n ?? 0) < 3) await emailLink(user.id, email, 'reset');
    }
    return { ok: true };
  });

  app.post('/api/auth/reset', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const password = typeof b['password'] === 'string' ? b['password'] : '';
    if (password.length < PASSWORD_MIN || password.length > 200) return reply.code(400).send({ error: `choose a password of at least ${PASSWORD_MIN} characters` });
    const userId = await useLink(str(b['token']), 'reset');
    if (!userId) return reply.code(400).send({ error: 'this link has expired or was already used — ask for a new one' });
    const [user] = await db
      .update(schema.users)
      .set({ passwordHash: await hashPassword(password), emailVerifiedAt: sql`coalesce(${schema.users.emailVerifiedAt}, now())` })
      .where(eq(schema.users.id, userId))
      .returning({ email: schema.users.email });
    // A new password ends every other session, and lifts the lock on the address.
    await db.delete(schema.sessions).where(eq(schema.sessions.userId, userId));
    if (user) await db.delete(schema.signInLimits).where(eq(schema.signInLimits.key, user.email));
    await startSession(reply, userId);
    await db.insert(schema.auditLog).values({ actorType: 'user', actorId: userId, action: 'account.password-reset', target: userId });
    return { ok: true };
  });
}

// Proov's own accounts (apps/api/src/auth.ts):
//   POST /api/auth/signup {email, name?, company?}            account + organization; a link to confirm the email
//   POST /api/auth/verify {token, password}                   the link's page: choose the password, signed in
//   POST /api/auth/signin {email, password}                   session cookie (5 wrong passwords lock the address for 15 minutes)
//   POST /api/auth/signout
//   GET  /api/auth/me                                         who is signed in, in which organization, and whether a founder
//   POST /api/auth/forgot {email}                             a link to set a new password (always answers the same)
//   POST /api/auth/reset {token, password}                    new password; every other session ends
//   GET  /api/auth/invite?token=                              an invitation: organization, address, role
//   POST /api/auth/join {token, password, name?}              a new account through an invitation
//   POST /api/auth/accept {token}                             a signed-in person joins (same address only)
//   POST /api/auth/switch {orgId}                             work in another of one's organizations
//   POST /api/auth/leave                                      leave the current organization
// Answers never say whether an address has an account (an invitation's own link may: it went to it).
// The password is chosen only on the emailed link, by whoever reads that inbox: signing up first
// with someone else's address gains nothing, and a link never signs anyone in by itself.
// accept, switch and leave are the person's own, so a viewer may use them (app.ts PERSONAL_ROUTES).

import { seal, unseal, type SealedSecret } from '@proov/auth-kit';
import { isFounder } from '@proov/config';
import { schema } from '@proov/db';
import type { Notifier } from '@proov/notify';
import { and, count, desc, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  checkPassword,
  deviceOf,
  newRecoveryCodes,
  newTotpSecret,
  otpauthUri,
  recoveryHash,
  totpStep,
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
import { isUuid, memberOf, NEEDS_OWNER, orgLocked, ownersOf, revokeWhatTheyMade, sessionMember, type ApiContext } from '../context.js';

const LINK_HOURS = { verify: 24, reset: 1 } as const;
/** How long a right password waits for its two-step code. */
const TWO_STEP_MINUTES = 5;
/** Sign-in attempts per address of the requester in ten minutes, whatever the email. */
const PER_IP = 30;
const perIp = new Map<string, { n: number; since: number }>();

function ipAllowed(ip: string): boolean {
  const now = Date.now();
  // Addresses quiet for ten minutes are forgotten, so the list cannot grow without end.
  if (perIp.size > 10_000) for (const [k, v] of perIp) if (now - v.since > 600_000) perIp.delete(k);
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
  // Sign-in, sign-up and a person's own account span organizations (or come before one is
  // known): the owner's handle, not row-level security's.
  const db = ctx.systemDb;
  const { cfg } = ctx;
  const secure = cfg.PUBLIC_BASE_URL.startsWith('https://');
  const base = cfg.PUBLIC_BASE_URL.replace(/\/+$/, '');

  /** Sent without making the request wait: an address with an account answers as fast as one
   *  without, and a mail server that is down is logged, not shown as an error. */
  const send = (m: { to: string; subject: string; text: string }) =>
    void alerts.email(m).catch((e: unknown) => console.error(`[auth] email to ${m.to} not sent: ${(e as Error).message}`));

  /** A password refused because it is known from data breaches, or null. */
  const breached = async (password: string): Promise<string | null> => {
    const n = await ctx.breaches?.(password);
    return n ? `this password appears in ${n.toLocaleString('en')} known data breaches — choose another one` : null;
  };

  async function emailLink(userId: string, to: string, purpose: 'verify' | 'reset'): Promise<void> {
    const token = newToken();
    await db.insert(schema.emailTokens).values({ userId, purpose, tokenHash: sha256(token), expiresAt: new Date(Date.now() + LINK_HOURS[purpose] * 3_600_000) });
    const link = `${base}/#/${purpose}?token=${token}`;
    send(
      purpose === 'verify'
        ? { to, subject: 'Confirm your email for Proov', text: `Open this link to confirm your email and choose your Proov password:\n\n${link}\n\nIt works for ${LINK_HOURS.verify} hours. If you did not sign up, ignore this email — nothing happens without it.` }
        : { to, subject: 'Set a new Proov password', text: `Open this link to set a new password:\n\n${link}\n\nIt works for ${LINK_HOURS.reset} hour and once. If you did not ask for it, ignore this email — your password stays as it is.` },
    );
  }

  /** A session in `orgId`, or in the person's first organization. Someone who left every team
   *  gets a new organization of their own, as at sign-up. */
  async function startSession(req: FastifyRequest, reply: FastifyReply, userId: string, orgId?: string): Promise<void> {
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
    await db.insert(schema.sessions).values({ userId, orgId: org, tokenHash: sha256(token), expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000), userAgent: (req.headers['user-agent'] ?? '').slice(0, 300) || null, ip: req.ip });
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
    if (!isEmail(email)) return reply.code(400).send({ error: 'enter a valid email address' });
    if (!ipAllowed(req.ip)) return reply.code(429).send({ error: 'too many attempts from this address — try again in a few minutes' });

    const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email));
    if (existing) {
      // Same answer as a new account; the owner of the address learns what happened by email.
      if (existing.emailVerifiedAt) send({ to: email, subject: 'You already have a Proov account', text: `Someone tried to sign up to Proov with this email. You already have an account: sign in at ${base}, or set a new password from the sign-in page.` });
      else await emailLink(existing.id, email, 'verify');
      return { ok: true, next: 'verify' };
    }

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
      const [user] = await tx.insert(schema.users).values({ email, name }).returning({ id: schema.users.id });
      await tx.insert(schema.memberships).values({ orgId, userId: user!.id, role: 'owner' });
      await tx.insert(schema.auditLog).values({ orgId, actorType: 'user', actorId: user!.id, action: 'account.signup', target: user!.id });
    });
    const [user] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
    await emailLink(user!.id, email, 'verify');
    return { ok: true, next: 'verify' };
  });

  app.post('/api/auth/verify', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const password = typeof b['password'] === 'string' ? b['password'] : '';
    if (password.length < PASSWORD_MIN || password.length > 200) return reply.code(400).send({ error: `choose a password of at least ${PASSWORD_MIN} characters` });
    if (!ipAllowed(req.ip)) return reply.code(429).send({ error: 'too many attempts from this address — try again in a few minutes' });
    const known = await breached(password);
    if (known) return reply.code(400).send({ error: known });
    const userId = await useLink(str(b['token']), 'verify');
    if (!userId) return reply.code(400).send({ error: 'this link has expired or was already used — sign up again for a new one' });
    await db.update(schema.users).set({ passwordHash: await hashPassword(password), emailVerifiedAt: new Date() }).where(eq(schema.users.id, userId));
    // Any other confirmation link sent to this address stops working: the password is chosen once.
    await db.update(schema.emailTokens).set({ usedAt: new Date() }).where(and(eq(schema.emailTokens.userId, userId), eq(schema.emailTokens.purpose, 'verify'), isNull(schema.emailTokens.usedAt)));
    await startSession(req, reply, userId);
    await db.insert(schema.auditLog).values({ actorType: 'user', actorId: userId, action: 'account.verified', target: userId });
    return { ok: true };
  });

  /** Counts one attempt for `key` before it is checked, in one statement — attempts sent at the
   *  same moment share the same five instead of each reading "no failures yet" — and returns when
   *  its lock ends, or null. Only a lock that has run out starts the count again. */
  async function attempt(key: string): Promise<Date | null> {
    const L = schema.signInLimits;
    const [count] = await db
      .insert(L)
      .values({ key, failures: 1 })
      .onConflictDoUpdate({
        target: L.key,
        set: {
          failures: sql`case when ${L.lockedUntil} <= now() then 1 else ${L.failures} + 1 end`,
          lockedUntil: sql`case when ${L.lockedUntil} <= now() then null else ${L.lockedUntil} end`,
          updatedAt: new Date(),
        },
      })
      .returning({ failures: L.failures, lockedUntil: L.lockedUntil });
    if (count?.lockedUntil) return count.lockedUntil;
    if ((count?.failures ?? 0) <= SIGN_IN_FAILURES) return null;
    const [locked] = await db
      .update(L)
      .set({ lockedUntil: sql`coalesce(${L.lockedUntil}, now() + make_interval(mins => ${SIGN_IN_LOCK_MINUTES}))` })
      .where(eq(L.key, key))
      .returning({ lockedUntil: L.lockedUntil });
    return locked?.lockedUntil ?? null;
  }
  const minutesUntil = (t: Date) => Math.max(1, Math.ceil((t.getTime() - Date.now()) / 60_000));

  /** The end of every sign-in: a browser this account has not signed in from before is emailed to
   *  its owner, then the session starts. */
  async function finishSignIn(req: FastifyRequest, reply: FastifyReply, user: { id: string; email: string }): Promise<void> {
    const ua = (req.headers['user-agent'] ?? '').slice(0, 300);
    const signins = await db
      .select({ ua: sql<string | null>`${schema.auditLog.meta}->>'ua'` })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.actorId, user.id), eq(schema.auditLog.action, 'account.signin')));
    if (signins.length && !signins.some((x) => x.ua === ua)) {
      send({
        to: user.email,
        subject: 'New sign-in to Proov',
        text: `Your Proov account was signed in to from ${deviceOf(ua)} (address ${req.ip}) at ${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC.\n\nIf it was you, there is nothing to do. If not, set a new password now from the sign-in page — that also signs out every other session: ${base}/#/forgot`,
      });
    }
    await startSession(req, reply, user.id);
    await db.insert(schema.auditLog).values({ actorType: 'user', actorId: user.id, action: 'account.signin', target: user.id, meta: { ua, ip: req.ip } });
  }

  app.post('/api/auth/signin', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const email = str(b['email']).toLowerCase();
    const password = typeof b['password'] === 'string' ? b['password'] : '';
    if (!ipAllowed(req.ip)) return reply.code(429).send({ error: 'too many attempts from this address — try again in a few minutes' });
    const lockedUntil = await attempt(email);
    if (lockedUntil) return reply.code(429).send({ error: `too many wrong passwords — try again in ${minutesUntil(lockedUntil)} minute(s), or set a new password` });
    const [user] = email ? await db.select().from(schema.users).where(eq(schema.users.email, email)) : [];
    const ok = await checkPassword(password, user?.passwordHash ?? null);
    if (!ok || !user) return reply.code(401).send({ error: 'wrong email or password' });
    await db.delete(schema.signInLimits).where(eq(schema.signInLimits.key, email));
    if (!user.emailVerifiedAt) {
      await emailLink(user.id, email, 'verify');
      return reply.code(403).send({ error: 'confirm your email first — we sent you a new link', next: 'verify' });
    }
    // Two-step sign-in on: the password is right, and a short ticket waits for the code.
    if (user.totpEnabledAt) {
      const ticket = newToken();
      await db.insert(schema.emailTokens).values({ userId: user.id, purpose: 'two-step', tokenHash: sha256(ticket), expiresAt: new Date(Date.now() + TWO_STEP_MINUTES * 60_000) });
      return { ok: false, next: 'two-step', ticket };
    }
    await finishSignIn(req, reply, user);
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
    const [found] = await db.select({ id: schema.users.id, email: schema.users.email, name: schema.users.name, totpEnabledAt: schema.users.totpEnabledAt }).from(schema.users).where(eq(schema.users.id, m.userId!));
    const user = found ? { id: found.id, email: found.email, name: found.name, twoStep: Boolean(found.totpEnabledAt) } : undefined;
    const [org] = await db.select({ id: schema.organizations.id, name: schema.organizations.name, plan: schema.organizations.plan }).from(schema.organizations).where(eq(schema.organizations.id, m.orgId));
    const orgs = await db
      .select({ id: schema.organizations.id, name: schema.organizations.name, role: schema.memberships.role })
      .from(schema.memberships)
      .innerJoin(schema.organizations, eq(schema.organizations.id, schema.memberships.orgId))
      .where(eq(schema.memberships.userId, m.userId!))
      .orderBy(schema.memberships.createdAt);
    return { user, org, role: m.role, orgs, founder: isFounder(cfg, found?.email) };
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
    const known = await breached(password);
    if (known) return reply.code(400).send({ error: known });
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
    await startSession(req, reply, user.id, inv.orgId);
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
    const userId = m.userId;
    const left = await orgLocked(db, m.orgId, async (tx) => {
      if (m.role === 'owner' && (await ownersOf(tx, m.orgId)) <= 1) return false;
      await tx.delete(schema.memberships).where(and(eq(schema.memberships.orgId, m.orgId), eq(schema.memberships.userId, userId)));
      await tx.delete(schema.sessions).where(and(eq(schema.sessions.orgId, m.orgId), eq(schema.sessions.userId, userId)));
      await revokeWhatTheyMade(tx, m.orgId, userId);
      return true;
    });
    if (!left) return reply.code(409).send({ error: NEEDS_OWNER });
    await db.insert(schema.auditLog).values({ orgId: m.orgId, actorType: 'user', actorId: m.userId, action: 'team.leave', target: m.userId });
    // Carry on in another of their organizations (a new one of their own if this was the last).
    await startSession(req, reply, m.userId);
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
    const known = await breached(password);
    if (known) return reply.code(400).send({ error: known });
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
    await startSession(req, reply, userId);
    await db.insert(schema.auditLog).values({ actorType: 'user', actorId: userId, action: 'account.password-reset', target: userId });
    return { ok: true };
  });

  // ---- the person's own sessions (personal routes: a viewer may use them too) ----------------
  const own = (req: FastifyRequest, reply: FastifyReply) => {
    const m = memberOf(req);
    if (m.via !== 'session' || !m.userId) return void reply.code(403).send({ error: 'sessions are managed from the dashboard' });
    return { userId: m.userId, current: sha256(readCookie(req.headers.cookie, SESSION_COOKIE) ?? '') };
  };

  app.get('/api/auth/sessions', async (req, reply) => {
    const me = own(req, reply);
    if (!me) return reply;
    const rows = await db
      .select({ id: schema.sessions.id, tokenHash: schema.sessions.tokenHash, userAgent: schema.sessions.userAgent, ip: schema.sessions.ip, createdAt: schema.sessions.createdAt, lastSeenAt: schema.sessions.lastSeenAt, org: schema.organizations.name })
      .from(schema.sessions)
      .innerJoin(schema.organizations, eq(schema.organizations.id, schema.sessions.orgId))
      .where(and(eq(schema.sessions.userId, me.userId), gt(schema.sessions.expiresAt, new Date())))
      .orderBy(desc(schema.sessions.lastSeenAt));
    return rows.map(({ tokenHash, userAgent, ...r }) => ({ ...r, device: deviceOf(userAgent), current: tokenHash === me.current }));
  });

  app.delete('/api/auth/sessions/:id', async (req, reply) => {
    const me = own(req, reply);
    if (!me) return reply;
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const ended = await db.delete(schema.sessions).where(and(eq(schema.sessions.id, id), eq(schema.sessions.userId, me.userId))).returning({ id: schema.sessions.id });
    if (!ended.length) return reply.code(404).send({ error: 'session not found' });
    await db.insert(schema.auditLog).values({ actorType: 'user', actorId: me.userId, action: 'account.session-end', target: id });
    return { ok: true };
  });

  app.post('/api/auth/sessions/end-others', async (req, reply) => {
    const me = own(req, reply);
    if (!me) return reply;
    const ended = await db.delete(schema.sessions).where(and(eq(schema.sessions.userId, me.userId), ne(schema.sessions.tokenHash, me.current))).returning({ id: schema.sessions.id });
    await db.insert(schema.auditLog).values({ actorType: 'user', actorId: me.userId, action: 'account.sessions-end-others', target: me.userId, meta: { ended: ended.length } });
    return { ok: true, ended: ended.length };
  });

  // ---- two-step sign-in with an authenticator app -------------------------------------------
  const owner = (userId: string) => `user:${userId}`;
  const WRONG_CODE = 'that code is not right — use the current code from your authenticator app, or one of your recovery codes';

  /** A current authenticator code (each 30-second step used once) or an unused recovery code
   *  (removed in the same statement that finds it), for `user`. */
  async function codeIsRight(user: { id: string; totpSecret: unknown; totpLastStep: number | null }, code: string): Promise<'app' | 'recovery' | null> {
    const U = schema.users;
    const secret = unseal(user.totpSecret as SealedSecret, ctx.vaultKey, owner(user.id));
    const step = totpStep(secret, code, user.totpLastStep);
    if (step !== null) {
      const [moved] = await db
        .update(U)
        .set({ totpLastStep: step })
        .where(and(eq(U.id, user.id), sql`(${U.totpLastStep} is null or ${U.totpLastStep} < ${step})`))
        .returning({ id: U.id });
      return moved ? 'app' : null;
    }
    const h = recoveryHash(code);
    const [used] = await db
      .update(U)
      .set({ recoveryCodes: sql`${U.recoveryCodes} - ${h}::text` })
      .where(and(eq(U.id, user.id), sql`jsonb_exists(${U.recoveryCodes}, ${h}::text)`))
      .returning({ left: U.recoveryCodes });
    if (!used) return null;
    await db.insert(schema.auditLog).values({ actorType: 'user', actorId: user.id, action: 'account.recovery-code-used', target: user.id, meta: { left: (used.left ?? []).length } });
    return 'recovery';
  }

  app.post('/api/auth/two-step/verify', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!ipAllowed(req.ip)) return reply.code(429).send({ error: 'too many attempts from this address — try again in a few minutes' });
    const T = schema.emailTokens;
    const [ticket] = await db
      .select({ id: T.id, userId: T.userId })
      .from(T)
      .where(and(eq(T.tokenHash, sha256(str(b['ticket']))), eq(T.purpose, 'two-step'), isNull(T.usedAt), gt(T.expiresAt, new Date())));
    if (!ticket) return reply.code(400).send({ error: 'this sign-in has expired — sign in again' });
    const lockedUntil = await attempt(`two-step:${ticket.userId}`);
    if (lockedUntil) return reply.code(429).send({ error: `too many wrong codes — try again in ${minutesUntil(lockedUntil)} minute(s)` });
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, ticket.userId));
    if (!user?.totpEnabledAt || !user.totpSecret) return reply.code(400).send({ error: 'this sign-in has expired — sign in again' });
    if (!(await codeIsRight(user, str(b['code'])))) return reply.code(401).send({ error: WRONG_CODE });
    const [used] = await db.update(T).set({ usedAt: new Date() }).where(and(eq(T.id, ticket.id), isNull(T.usedAt))).returning({ id: T.id });
    if (!used) return reply.code(400).send({ error: 'this sign-in has expired — sign in again' });
    await db.delete(schema.signInLimits).where(eq(schema.signInLimits.key, `two-step:${user.id}`));
    await finishSignIn(req, reply, user);
    return { ok: true };
  });

  app.post('/api/auth/two-step/setup', async (req, reply) => {
    const me = own(req, reply);
    if (!me) return reply;
    const [u] = await db.select({ email: schema.users.email, on: schema.users.totpEnabledAt }).from(schema.users).where(eq(schema.users.id, me.userId));
    if (u?.on) return reply.code(409).send({ error: 'two-step sign-in is already on' });
    const secret = newTotpSecret();
    await db.update(schema.users).set({ totpPending: seal(secret, ctx.vaultKey, owner(me.userId)) }).where(eq(schema.users.id, me.userId));
    return { secret, uri: otpauthUri(u!.email, secret) };
  });

  app.post('/api/auth/two-step/enable', async (req, reply) => {
    const me = own(req, reply);
    if (!me) return reply;
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, me.userId));
    if (!u?.totpPending) return reply.code(400).send({ error: 'start the set-up first' });
    const secret = unseal(u.totpPending as SealedSecret, ctx.vaultKey, owner(me.userId));
    const step = totpStep(secret, str(((req.body ?? {}) as Record<string, unknown>)['code']), null);
    if (step === null) return reply.code(400).send({ error: 'that code is not right — type the 6 digits your authenticator app shows now' });
    const codes = newRecoveryCodes();
    await db
      .update(schema.users)
      .set({ totpSecret: u.totpPending, totpPending: null, totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: codes.map(recoveryHash) })
      .where(eq(schema.users.id, me.userId));
    await db.insert(schema.auditLog).values({ actorType: 'user', actorId: me.userId, action: 'account.two-step-on', target: me.userId });
    send({ to: u.email, subject: 'Two-step sign-in is on for your Proov account', text: `From now on, signing in to Proov asks for a code from your authenticator app after your password. If you did not turn it on, set a new password now: ${base}/#/forgot` });
    return { recoveryCodes: codes };
  });

  app.post('/api/auth/two-step/disable', async (req, reply) => {
    const me = own(req, reply);
    if (!me) return reply;
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, me.userId));
    if (!u?.totpEnabledAt || !u.totpSecret) return reply.code(400).send({ error: 'two-step sign-in is not on' });
    const lockedUntil = await attempt(`two-step:${me.userId}`);
    if (lockedUntil) return reply.code(429).send({ error: `too many wrong codes — try again in ${minutesUntil(lockedUntil)} minute(s)` });
    if (!(await codeIsRight(u, str(((req.body ?? {}) as Record<string, unknown>)['code'])))) return reply.code(401).send({ error: WRONG_CODE });
    await db.delete(schema.signInLimits).where(eq(schema.signInLimits.key, `two-step:${me.userId}`));
    await db.update(schema.users).set({ totpSecret: null, totpPending: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: null }).where(eq(schema.users.id, me.userId));
    await db.insert(schema.auditLog).values({ actorType: 'user', actorId: me.userId, action: 'account.two-step-off', target: me.userId });
    send({ to: u.email, subject: 'Two-step sign-in is off for your Proov account', text: `Signing in to Proov no longer asks for an authenticator code. If you did not turn it off, set a new password now and turn it on again: ${base}/#/forgot` });
    return { ok: true };
  });
}

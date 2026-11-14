// Test logins of a site (one per role). Passwords go in, never come out: every response is a
// summary without the secret, and the audit log records who changed which role, not the value.
//   GET    /api/projects/:id/logins                    saved logins + whether they can be used
//   POST   /api/projects/:id/logins {role, loginUrl, username, password?, totp?, keepDays?}   add or replace a role
//          (keepDays: 1 | 7 | 30 | 90 days, null = until deleted, left out = keep the current date)
//          (totp: authenticator setup key or otpauth:// link; null removes it; left out keeps it;
//           emailLogin: sign-in codes / links come by email to the login's Proov inbox address;
//           kind "session" + session: a pasted signed-in session for Google / Microsoft-only sign-in,
//           loginUrl then being a page only that account can open)
//   DELETE /api/projects/:id/logins/:loginId
//   POST   /api/projects/:id/logins/:loginId/test      log in now in a fresh browser
//   POST   /api/sites/login-check {target}             does the site open with a login page? (before a first scan)
//   POST   /api/sites {target}                         the site for an address, created if new (to add logins first)

import { inboxAddress } from '@proov/core/inbox';
import { schema } from '@proov/db';
import { deleteLogin, detectLoginWall, drawPage, getOrCreateProject, isVerified, listLogins, loginShotKey, loginUrlProblem, ROLE_NAME, saveLogin, siteHeaders, testSavedLogin } from '@proov/pipeline';
import { isPrivateOrReservedHost } from '@proov/safety';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { artifactPath, BROWSER_BUSY, cleanTarget, isUuid, memberOf, orgProject, takeBrowserSlot, type ApiContext } from '../context.js';

interface LoginBody {
  role?: string;
  loginUrl?: string;
  username?: string;
  password?: string;
  totp?: string | null;
  emailLogin?: boolean;
  kind?: string;
  session?: string;
  keepDays?: number | null;
  entryChoice?: string | null;
}

export const KEEP_DAYS = [1, 7, 30, 90] as const;

const isLocalHost = (url: string) => {
  try {
    const h = new URL(url).hostname;
    return h === 'localhost' || isPrivateOrReservedHost(h);
  } catch {
    return false;
  }
};

export function registerLoginRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const testing = new Set<string>();

  /** The project, and why its logins cannot be used (null when they can). */
  const projectFor = async (req: FastifyRequest, id: string) => {
    const p = await orgProject(ctx, req, id);
    if (!p?.origin || !/^https?:/.test(p.origin)) return null;
    const usable = ctx.cfg.LOCAL_DEV_TRUST_TARGETS || (await isVerified(ctx.db, p.id));
    return { project: p, blocked: usable ? null : 'Verify you own this site first — test logins are only used on verified sites.' };
  };

  app.post('/api/sites/login-check', async (req, reply) => {
    const t = cleanTarget((req.body as { target?: string } | null)?.target);
    if ('error' in t) return reply.code(400).send(t);
    // An app drawn by scripts is drawn in a browser when one is free; without one, the check says what its HTML shows.
    const draw = async (url: string, allowPrivate: boolean) => {
      const release = takeBrowserSlot();
      if (!release) return null;
      try {
        return await drawPage(url, { allowPrivate });
      } finally {
        release();
      }
    };
    return detectLoginWall(t.target, { trustTargets: ctx.cfg.LOCAL_DEV_TRUST_TARGETS, userAgent: ctx.cfg.SCANNER_USER_AGENT, draw });
  });

  app.post('/api/sites', async (req, reply) => {
    const t = cleanTarget((req.body as { target?: string } | null)?.target);
    if ('error' in t) return reply.code(400).send(t);
    const p = await getOrCreateProject(ctx.db, t.target, memberOf(req).orgId);
    return { id: p.projectId, origin: p.origin };
  });

  app.get('/api/projects/:id/logins', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const r = await projectFor(req, id);
    if (!r) return reply.code(404).send({ error: 'site not found' });
    const logins = (await listLogins(ctx.db, id, ctx.vaultKey)).map((l) => ({ ...l, ...(ctx.inbox ? { inboxAddress: inboxAddress(id, l.role, ctx.inbox.domain) } : {}) }));
    return { logins, blocked: r.blocked, keepDays: KEEP_DAYS, inbox: ctx.inbox ? { domain: ctx.inbox.domain } : null };
  });

  app.post('/api/projects/:id/logins', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const r = await projectFor(req, id);
    if (!r) return reply.code(404).send({ error: 'site not found' });
    if (r.blocked) return reply.code(403).send({ error: r.blocked });
    const b = (req.body ?? {}) as LoginBody;
    const role = String(b.role ?? '').trim();
    const loginUrl = String(b.loginUrl ?? '').trim();
    const username = String(b.username ?? '').trim();
    const password = typeof b.password === 'string' && b.password.length ? b.password : undefined;
    if (!ROLE_NAME.test(role)) return reply.code(400).send({ error: 'name the account in 1–30 letters or numbers, like "customer" or "admin"' });
    const urlProblem = loginUrlProblem(loginUrl, r.project.origin!, { allowHttp: ctx.cfg.LOCAL_DEV_TRUST_TARGETS && isLocalHost(loginUrl) });
    if (urlProblem) return reply.code(400).send({ error: urlProblem });
    const kind = b.kind === 'session' ? 'session' : b.kind === 'password' ? 'password' : undefined;
    const session = typeof b.session === 'string' && b.session.trim() ? b.session.slice(0, 200_000) : undefined;
    if (kind !== 'session' && (!username || username.length > 200)) return reply.code(400).send({ error: 'enter the username or email of the test account' });
    if (username.length > 200) return reply.code(400).send({ error: 'the account name is too long' });
    if (password !== undefined && password.length > 500) return reply.code(400).send({ error: 'password too long' });
    const totp = b.totp === null ? null : typeof b.totp === 'string' && b.totp.trim() ? b.totp.trim().slice(0, 1000) : undefined;
    const emailLogin = typeof b.emailLogin === 'boolean' ? b.emailLogin : undefined;
    const entryChoice = b.entryChoice === undefined ? undefined : typeof b.entryChoice === 'string' && b.entryChoice.trim() ? b.entryChoice.trim().slice(0, 120) : null;
    if (emailLogin && !ctx.inbox) return reply.code(400).send({ error: 'this Proov server has no test inbox set up, so email sign-in is not available' });
    const keepDays = b.keepDays === undefined ? undefined : b.keepDays === null ? null : Number(b.keepDays);
    if (typeof keepDays === 'number' && !(KEEP_DAYS as readonly number[]).includes(keepDays)) return reply.code(400).send({ error: `keepDays must be one of ${KEEP_DAYS.join(', ')} or null` });
    try {
      const saved = await saveLogin(ctx.db, ctx.vaultKey, id, {
        role,
        loginUrl,
        username,
        ...(keepDays !== undefined ? { keepDays } : {}),
        ...(password ? { password } : {}),
        ...(totp !== undefined ? { totp } : {}),
        ...(emailLogin !== undefined ? { emailLogin } : {}),
        ...(entryChoice !== undefined ? { entryChoice } : {}),
        ...(kind ? { kind } : {}),
        ...(session ? { session } : {}),
      });
      await ctx.db
        .insert(schema.auditLog)
        .values({
          orgId: memberOf(req).orgId,
          actorType: 'user',
          actorId: memberOf(req).userId ?? 'api-key',
          action: 'login.save',
          target: id,
          meta: {
            role,
            passwordChanged: !!password,
            authenticator: totp === undefined ? 'kept' : totp ? 'set' : 'removed',
            ...(emailLogin !== undefined ? { emailLogin } : {}),
            ...(kind ? { kind, sessionChanged: !!session } : {}),
          },
        });
      return saved;
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.delete('/api/projects/:id/logins/:loginId', async (req, reply) => {
    const { id, loginId } = req.params as { id: string; loginId: string };
    if (!isUuid(id) || !isUuid(loginId)) return reply.code(400).send({ error: 'bad id' });
    if (!(await orgProject(ctx, req, id)) || !(await deleteLogin(ctx.db, id, loginId))) return reply.code(404).send({ error: 'not found' });
    await ctx.storage.delete(loginShotKey(loginId)).catch((e: unknown) => console.warn(`  [logins] could not delete the landing screenshot: ${(e as Error).message}`));
    await ctx.db.insert(schema.auditLog).values({ orgId: memberOf(req).orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action: 'login.delete', target: id, meta: { loginId } });
    return { ok: true };
  });

  app.post('/api/projects/:id/logins/:loginId/test', async (req, reply) => {
    const { id, loginId } = req.params as { id: string; loginId: string };
    if (!isUuid(id) || !isUuid(loginId)) return reply.code(400).send({ error: 'bad id' });
    const r = await projectFor(req, id);
    if (!r) return reply.code(404).send({ error: 'site not found' });
    if (r.blocked) return reply.code(403).send({ error: r.blocked });
    if (testing.has(loginId)) return reply.code(409).send({ error: 'this login is being tested already' });
    const release = takeBrowserSlot();
    if (!release) return reply.code(429).send({ error: BROWSER_BUSY });
    testing.add(loginId);
    try {
      const headers = await siteHeaders(ctx.db, ctx.vaultKey, id).catch(() => ({}));
      const out = await testSavedLogin(ctx.db, ctx.vaultKey, id, loginId, {
        allowPrivate: ctx.cfg.LOCAL_DEV_TRUST_TARGETS,
        storage: ctx.storage,
        ...(ctx.inbox ? { inbox: ctx.inbox } : {}),
        ...(Object.keys(headers).length ? { siteHeaders: { site: r.project.origin!, headers } } : {}),
      });
      if (!out) return reply.code(404).send({ error: 'not found' });
      await ctx.db.insert(schema.auditLog).values({ orgId: memberOf(req).orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action: 'login.test', target: id, meta: { loginId, ok: out.ok } });
      const { shotKey, ...rest } = out;
      return { ...rest, shotSrc: shotKey ? `${artifactPath(shotKey)}?t=${Date.now()}` : null };
    } finally {
      testing.delete(loginId);
      release();
    }
  });
}

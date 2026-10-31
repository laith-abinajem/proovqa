// Scheduled monitoring.
//   GET    /api/monitors
//   POST   /api/monitors {target, intervalHours, notifyEmail?, slackWebhook?, teamsWebhook?, onlyChanges?, maxPages?, maxFullPages?}
//   PATCH  /api/monitors/:id {enabled?, intervalHours?, notifyEmail?, slackWebhook?, teamsWebhook?, onlyChanges?}
//   DELETE /api/monitors/:id
//   POST   /api/monitors/:id/run          run now
//   POST   /api/monitors/:id/test-alert   send a test email / Slack / Teams message

import { schema } from '@proov/db';
import { isEmail, isSlackWebhook, isTeamsWebhook, type Notifier } from '@proov/notify';
import { assertScanLeft, fitPages, getOrCreateProject, monitorRefusal, PlanLimitError, planFor, runDueMonitors, type ScanOptions } from '@proov/pipeline';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { cleanTarget, isUuid, memberOf, orgLocked, type ApiContext } from '../context.js';

/** Test alerts one organization may send in an hour. */
export const TEST_ALERTS_PER_HOUR = 10;

interface MonitorBody {
  target?: string;
  intervalHours?: number;
  notifyEmail?: string | null;
  slackWebhook?: string | null;
  teamsWebhook?: string | null;
  onlyChanges?: boolean;
  enabled?: boolean;
  maxPages?: number;
  maxFullPages?: number;
  /** "This page": only the given address, as a visitor and with each test login. */
  onlyPage?: boolean;
}

/** Validate the editable fields; returns the update set or an error message. */
function monitorFields(b: MonitorBody): { set: Partial<typeof schema.monitors.$inferInsert> } | { error: string } {
  const set: Partial<typeof schema.monitors.$inferInsert> = {};
  if (b.intervalHours !== undefined) {
    const h = Math.round(Number(b.intervalHours));
    if (!(h >= 1 && h <= 720)) return { error: 'intervalHours must be between 1 and 720' };
    set.intervalHours = h;
  }
  if (b.notifyEmail !== undefined) {
    const e = (b.notifyEmail ?? '').trim();
    if (e && !isEmail(e)) return { error: 'notifyEmail is not a valid email address' };
    set.notifyEmail = e || null;
  }
  if (b.slackWebhook !== undefined) {
    const w = (b.slackWebhook ?? '').trim();
    if (w && !isSlackWebhook(w)) return { error: 'slackWebhook must be a Slack incoming-webhook URL (https://hooks.slack.com/services/…)' };
    set.slackWebhook = w || null;
  }
  if (b.teamsWebhook !== undefined) {
    const w = (b.teamsWebhook ?? '').trim();
    if (w && !isTeamsWebhook(w)) return { error: 'teamsWebhook must be a Microsoft Teams Workflows webhook URL (…environment.api.powerplatform.com/…/workflows/… — Teams → channel → Workflows → "Send webhook alerts to a channel")' };
    set.teamsWebhook = w || null;
  }
  if (b.onlyChanges !== undefined) set.onlyChanges = !!b.onlyChanges;
  if (b.enabled !== undefined) set.enabled = !!b.enabled;
  return { set };
}

/** Never send a full webhook URL back to the browser (it is a secret). */
const maskWebhook = (w: string | null) => (w ? `${w.slice(0, 35)}…` : null);

export function registerMonitorRoutes(app: FastifyInstance, ctx: ApiContext, alerts: Notifier): void {
  /** A monitor of one of the caller's organization's sites, or null (see orgProject). */
  const orgMonitor = async (req: FastifyRequest, id: string) => {
    const [row] = await ctx.db
      .select({ m: schema.monitors })
      .from(schema.monitors)
      .innerJoin(schema.projects, eq(schema.projects.id, schema.monitors.projectId))
      .where(and(eq(schema.monitors.id, id), eq(schema.projects.orgId, memberOf(req).orgId)));
    return row?.m ?? null;
  };

  app.get('/api/monitors', async (req) => {
    const rows = (
      await ctx.db
        .select({ m: schema.monitors })
        .from(schema.monitors)
        .innerJoin(schema.projects, eq(schema.projects.id, schema.monitors.projectId))
        .where(eq(schema.projects.orgId, memberOf(req).orgId))
        .orderBy(desc(schema.monitors.createdAt))
    ).map((r) => r.m);
    const scanIds = rows.map((m) => m.lastScanId).filter((x): x is string => !!x);
    const scans = scanIds.length
      ? await ctx.db.select({ id: schema.scans.id, status: schema.scans.status, verdict: schema.scans.verdict, finishedAt: schema.scans.finishedAt }).from(schema.scans).where(inArray(schema.scans.id, scanIds))
      : [];
    return rows.map((m) => ({ ...m, slackWebhook: maskWebhook(m.slackWebhook), teamsWebhook: maskWebhook(m.teamsWebhook), lastScan: scans.find((s) => s.id === m.lastScanId) ?? null }));
  });

  app.post('/api/monitors', async (req, reply) => {
    const b = (req.body ?? {}) as MonitorBody;
    const t = cleanTarget(b.target);
    if ('error' in t) return reply.code(400).send(t);
    if (!/^https?:\/\//i.test(t.target)) return reply.code(400).send({ error: 'monitors watch websites (http/https)' });
    const f = monitorFields({ intervalHours: 24, ...b });
    if ('error' in f) return reply.code(400).send(f);
    const options: ScanOptions = {};
    if (b.maxPages) options.maxPages = Math.min(Math.max(1, Number(b.maxPages)), 500);
    if (b.maxFullPages) options.maxFullPages = Math.min(Math.max(0, Number(b.maxFullPages)), 50);
    if (b.onlyPage === true) {
      options.onlyPage = true;
      options.maxPages = 1;
    }
    const orgId = memberOf(req).orgId;
    const plan = await planFor(ctx.db, orgId);
    const fitted = fitPages(plan, options);
    const p = await getOrCreateProject(ctx.db, t.target, orgId);
    // Counted and added under the organization's lock: two requests at once cannot both take the last monitor.
    const made = await orgLocked(ctx.db, orgId, async (tx) => {
      const [c] = await tx.select({ n: count() }).from(schema.monitors).innerJoin(schema.projects, eq(schema.projects.id, schema.monitors.projectId)).where(eq(schema.projects.orgId, orgId));
      const no = monitorRefusal(plan, c?.n ?? 0);
      if (no) return { error: no };
      const [row] = await tx
        .insert(schema.monitors)
        .values({ projectId: p.projectId, target: t.target, intervalHours: 24, options: fitted.options as Record<string, unknown>, ...f.set })
        .returning();
      return { row: row! };
    });
    if ('error' in made) return reply.code(402).send({ error: made.error });
    const m = made.row;
    await ctx.db.insert(schema.auditLog).values({ orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action: 'monitor.create', target: m.id, meta: { target: t.target } });
    return { ...m, slackWebhook: maskWebhook(m.slackWebhook), teamsWebhook: maskWebhook(m.teamsWebhook), ...(fitted.note ? { note: fitted.note } : {}) };
  });

  app.patch('/api/monitors/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const f = monitorFields((req.body ?? {}) as MonitorBody);
    if ('error' in f) return reply.code(400).send(f);
    if (!Object.keys(f.set).length) return reply.code(400).send({ error: 'nothing to update' });
    if (!(await orgMonitor(req, id))) return reply.code(404).send({ error: 'monitor not found' });
    const [m] = await ctx.db.update(schema.monitors).set(f.set).where(eq(schema.monitors.id, id)).returning();
    if (!m) return reply.code(404).send({ error: 'monitor not found' });
    return { ...m, slackWebhook: maskWebhook(m.slackWebhook), teamsWebhook: maskWebhook(m.teamsWebhook) };
  });

  app.delete('/api/monitors/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    if (!(await orgMonitor(req, id))) return reply.code(404).send({ error: 'monitor not found' });
    const rows = await ctx.db.delete(schema.monitors).where(eq(schema.monitors.id, id)).returning({ id: schema.monitors.id });
    return rows.length ? { ok: true } : reply.code(404).send({ error: 'monitor not found' });
  });

  app.post('/api/monitors/:id/run', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    if (!(await orgMonitor(req, id))) return reply.code(404).send({ error: 'monitor not found' });
    try {
      await assertScanLeft(ctx.db, memberOf(req).orgId);
    } catch (e) {
      if (e instanceof PlanLimitError) return reply.code(402).send({ error: e.message });
      throw e;
    }
    const [m] = await ctx.db.update(schema.monitors).set({ nextRunAt: new Date() }).where(eq(schema.monitors.id, id)).returning();
    if (!m) return reply.code(404).send({ error: 'monitor not found' });
    const queued = await runDueMonitors({ db: ctx.db, publicBaseUrl: ctx.cfg.PUBLIC_BASE_URL });
    const [after] = await ctx.db.select({ lastScanId: schema.monitors.lastScanId }).from(schema.monitors).where(eq(schema.monitors.id, id));
    return { queued: queued.includes(after?.lastScanId ?? ''), scanId: after?.lastScanId ?? null };
  });

  app.post('/api/monitors/:id/test-alert', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const m = await orgMonitor(req, id);
    if (!m) return reply.code(404).send({ error: 'monitor not found' });
    // Test alerts go to addresses the caller typed: a few an hour per organization, so nobody can
    // send mail or webhook posts to strangers through Proov.
    const orgId = memberOf(req).orgId;
    const [recent] = await ctx.db
      .select({ n: count() })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.orgId, orgId), eq(schema.auditLog.action, 'monitor.test-alert'), sql`${schema.auditLog.createdAt} > now() - interval '1 hour'`));
    if ((recent?.n ?? 0) >= TEST_ALERTS_PER_HOUR) return reply.code(429).send({ error: `at most ${TEST_ALERTS_PER_HOUR} test alerts an hour — try again later` });
    await ctx.db.insert(schema.auditLog).values({ orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action: 'monitor.test-alert', target: m.id });
    const results: Record<string, string> = {};
    const text = `This is a test alert from Proov for ${m.target}. Real alerts arrive only when something changes.`;
    if (m.notifyEmail) {
      results['email'] = await alerts
        .email({ to: m.notifyEmail, subject: `Proov test alert — ${m.target}`, text })
        .then(() => 'sent', (e: unknown) => `failed: ${(e as Error).message}`);
    }
    if (m.slackWebhook) {
      results['slack'] = await alerts.slack(m.slackWebhook, text).then(() => 'sent', (e: unknown) => `failed: ${(e as Error).message}`);
    }
    if (m.teamsWebhook) {
      results['teams'] = await alerts.teams(m.teamsWebhook, `Proov test alert — ${m.target}`, text).then(() => 'sent', (e: unknown) => `failed: ${(e as Error).message}`);
    }
    if (!Object.keys(results).length) return reply.code(400).send({ error: 'add an email, a Slack webhook or a Teams webhook first' });
    return results;
  });
}

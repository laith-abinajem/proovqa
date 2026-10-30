// Scheduled monitoring.
//   GET    /api/monitors
//   POST   /api/monitors {target, intervalHours, notifyEmail?, slackWebhook?, teamsWebhook?, onlyChanges?, maxPages?, maxFullPages?}
//   PATCH  /api/monitors/:id {enabled?, intervalHours?, notifyEmail?, slackWebhook?, teamsWebhook?, onlyChanges?}
//   DELETE /api/monitors/:id
//   POST   /api/monitors/:id/run          run now
//   POST   /api/monitors/:id/test-alert   send a test email / Slack / Teams message

import { schema } from '@proov/db';
import { isEmail, isSlackWebhook, isTeamsWebhook, type Notifier } from '@proov/notify';
import { getOrCreateProject, runDueMonitors, type ScanOptions } from '@proov/pipeline';
import { desc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { cleanTarget, isUuid, type ApiContext } from '../context.js';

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
  app.get('/api/monitors', async () => {
    const rows = await ctx.db.select().from(schema.monitors).orderBy(desc(schema.monitors.createdAt));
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
    const p = await getOrCreateProject(ctx.db, t.target);
    const [m] = await ctx.db
      .insert(schema.monitors)
      .values({ projectId: p.projectId, target: t.target, intervalHours: 24, options: options as Record<string, unknown>, ...f.set })
      .returning();
    await ctx.db.insert(schema.auditLog).values({ actorType: 'user', actorId: 'local', action: 'monitor.create', target: m!.id, meta: { target: t.target } });
    return { ...m!, slackWebhook: maskWebhook(m!.slackWebhook), teamsWebhook: maskWebhook(m!.teamsWebhook) };
  });

  app.patch('/api/monitors/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const f = monitorFields((req.body ?? {}) as MonitorBody);
    if ('error' in f) return reply.code(400).send(f);
    if (!Object.keys(f.set).length) return reply.code(400).send({ error: 'nothing to update' });
    const [m] = await ctx.db.update(schema.monitors).set(f.set).where(eq(schema.monitors.id, id)).returning();
    if (!m) return reply.code(404).send({ error: 'monitor not found' });
    return { ...m, slackWebhook: maskWebhook(m.slackWebhook), teamsWebhook: maskWebhook(m.teamsWebhook) };
  });

  app.delete('/api/monitors/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const rows = await ctx.db.delete(schema.monitors).where(eq(schema.monitors.id, id)).returning({ id: schema.monitors.id });
    return rows.length ? { ok: true } : reply.code(404).send({ error: 'monitor not found' });
  });

  app.post('/api/monitors/:id/run', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const [m] = await ctx.db.update(schema.monitors).set({ nextRunAt: new Date() }).where(eq(schema.monitors.id, id)).returning();
    if (!m) return reply.code(404).send({ error: 'monitor not found' });
    const queued = await runDueMonitors({ db: ctx.db, publicBaseUrl: ctx.cfg.PUBLIC_BASE_URL });
    const [after] = await ctx.db.select({ lastScanId: schema.monitors.lastScanId }).from(schema.monitors).where(eq(schema.monitors.id, id));
    return { queued: queued.includes(after?.lastScanId ?? ''), scanId: after?.lastScanId ?? null };
  });

  app.post('/api/monitors/:id/test-alert', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const [m] = await ctx.db.select().from(schema.monitors).where(eq(schema.monitors.id, id));
    if (!m) return reply.code(404).send({ error: 'monitor not found' });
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

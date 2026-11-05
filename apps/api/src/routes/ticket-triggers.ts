// Test a ticket when it is ready: a site's setting (/api/projects/:id/ticket-trigger) and the public
// webhook its tracker calls; the webhook's secret is shown once, on the first save or a new address.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { schema } from '@proov/db';
import { connectedTracker, PlanLimitError, queueScan, removeTicketTrigger, saveTicketTrigger, ticketTestOptions, ticketTestUnderway, ticketTriggerFor, ticketTriggerForHook, trackerFor, type TicketTriggerSetting } from '@proov/pipeline';
import { fromTracker, ticketEvent, triggers, type TrackerConfig, type TrackerKind } from '@proov/trackers';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sha256 } from '../auth.js';
import { cleanTarget, isUuid, memberOf, orgProject, type ApiContext } from '../context.js';

export const TICKET_HOOK_ROUTE = '/api/hooks/tickets/:id/:token';

const text = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The setting from a request body over the saved one (or the site's own address), or a plain problem. */
function settingFrom(b: Record<string, unknown>, kind: string, before: TicketTriggerSetting | null, origin: string | null): TicketTriggerSetting | { error: string } {
  const pick = <K extends keyof TicketTriggerSetting>(k: K, read: (v: unknown) => TicketTriggerSetting[K], fallback: TicketTriggerSetting[K]) => (k in b ? read(b[k]) : (before?.[k] ?? fallback));
  const s: TicketTriggerSetting = {
    enabled: pick('enabled', (v) => v !== false, true),
    status: pick('status', (v) => text(v) || null, null),
    label: pick('label', (v) => text(v) || null, null),
    testUrl: pick('testUrl', (v) => text(v, 2000), origin ?? ''),
    envType: pick('envType', (v) => (v === 'test' ? 'test' : 'production'), 'production'),
    commentBack: pick('commentBack', (v) => v !== false, true),
    pullRequests: kind === 'github' && pick('pullRequests', (v) => v === true, false),
  };
  if (s.status && (kind === 'github' || kind === 'gitlab')) return { error: 'GitHub and GitLab issues are started by a label, not a status' };
  if (!s.status && !s.label && !s.pullRequests) return { error: kind === 'github' ? 'name the label that means "ready to test", or test pull requests' : kind === 'gitlab' ? 'name the label that means "ready to test"' : 'name the status or the label that means "ready to test"' };
  const t = cleanTarget(s.testUrl);
  if ('error' in t || !/^https?:\/\//i.test(t.target)) return { error: 'the address to test must be a website address (http or https)' };
  return { ...s, testUrl: t.target };
}

export function registerTicketTriggerRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const project = (req: FastifyRequest) => orgProject(ctx, req, (req.params as { id: string }).id);
  const hookUrl = (projectId: string, token: string) => `${ctx.cfg.PUBLIC_BASE_URL}/api/hooks/tickets/${projectId}/${token}`;
  const audit = (req: FastifyRequest, action: string, target: string, meta?: Record<string, unknown>) =>
    ctx.db.insert(schema.auditLog).values({ orgId: memberOf(req).orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action, target, ...(meta ? { meta } : {}) });

  app.get('/api/projects/:id/ticket-trigger', async (req, reply) => {
    const p = await project(req);
    if (!p) return reply.code(404).send({ error: 'site not found' });
    return { trigger: await ticketTriggerFor(ctx.db, p.id) };
  });

  app.put('/api/projects/:id/ticket-trigger', async (req, reply) => {
    const p = await project(req);
    if (!p) return reply.code(404).send({ error: 'site not found' });
    const tracker = await trackerFor(ctx.db, p.id);
    if (!tracker) return reply.code(400).send({ error: 'connect an issue tracker for this site first (Sites → Issue tracker)' });
    const before = await ticketTriggerFor(ctx.db, p.id);
    const s = settingFrom((req.body ?? {}) as Record<string, unknown>, tracker.kind, before, p.origin && /^https?:/.test(p.origin) ? `${p.origin}/` : null);
    if ('error' in s) return reply.code(400).send(s);
    const token = before ? null : randomBytes(32).toString('base64url');
    await saveTicketTrigger(ctx.db, p.id, s, token ? sha256(token) : undefined);
    await audit(req, 'ticket-trigger.save', p.id, { status: s.status, label: s.label, enabled: s.enabled });
    return { trigger: s, ...(token ? { hookUrl: hookUrl(p.id, token) } : {}) };
  });

  app.post('/api/projects/:id/ticket-trigger/secret', async (req, reply) => {
    const p = await project(req);
    if (!p) return reply.code(404).send({ error: 'site not found' });
    const s = await ticketTriggerFor(ctx.db, p.id);
    if (!s) return reply.code(404).send({ error: 'set up automatic ticket tests first' });
    const token = randomBytes(32).toString('base64url');
    await saveTicketTrigger(ctx.db, p.id, s, sha256(token));
    await audit(req, 'ticket-trigger.new-secret', p.id);
    return { hookUrl: hookUrl(p.id, token) };
  });

  app.delete('/api/projects/:id/ticket-trigger', async (req, reply) => {
    const p = await project(req);
    if (!p) return reply.code(404).send({ error: 'site not found' });
    await removeTicketTrigger(ctx.db, p.id);
    await audit(req, 'ticket-trigger.remove', p.id);
    return { ok: true };
  });

  // Public: the secret in the address is the only key, so a wrong one, an unknown site and a stopped
  // setting all answer the same "not found". Read with the owner's handle, as nobody is signed in.
  app.post(TICKET_HOOK_ROUTE, async (req, reply) => {
    const { id, token } = req.params as { id: string; token: string };
    const db = ctx.systemDb;
    const s = isUuid(id) ? await ticketTriggerForHook(db, id) : null;
    if (!s || !s.enabled || !sameHash(sha256(token), s.secretHash)) return reply.code(404).send({ error: 'not found' });
    const orgId = s.orgId;
    const tracker = await connectedTracker(db, ctx.vaultKey, id);
    if (!tracker) return { ignored: 'no issue tracker is connected for this site' };
    const event = ticketEvent(tracker.kind as TrackerKind, req.headers, req.body);
    if (!event) return { ignored: 'not a ticket event' };
    if (!fromTracker(event, tracker.config as TrackerConfig)) return { ignored: 'the ticket is not in the connected tracker' };
    if (!triggers(event, s)) return { ignored: 'the ticket did not reach the status or label' };
    const commit = event.pull?.moved ? event.pull.sha : undefined;
    if (commit ? await ticketTestUnderway(db, orgId, id, commit, new Date(), { commit: true }) : await ticketTestUnderway(db, orgId, id, event.key)) return { ignored: `${event.key} is already being tested` };
    try {
      const queued = await queueScan(db, s.testUrl, ticketTestOptions(s, id, event.key, commit), { orgId });
      await db.insert(schema.auditLog).values({ orgId, actorType: 'system', actorId: 'ticket-webhook', action: 'ticket.test', target: queued.scanId, meta: { key: event.key, kind: tracker.kind, ...(event.pull ? { pullRequest: true } : {}) } });
      return reply.code(202).send({ ...queued, key: event.key });
    } catch (e) {
      if (e instanceof PlanLimitError) return reply.code(402).send({ error: e.message });
      throw e;
    }
  });
}

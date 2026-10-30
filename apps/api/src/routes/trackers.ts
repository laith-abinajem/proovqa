// Issue trackers: send findings to GitHub Issues, Jira or Linear.
//   GET    /api/projects/:id/tracker            what is connected (no secrets)
//   PUT    /api/projects/:id/tracker {kind, …}  connect: checked with the tracker before saving
//          github: {token, repo} · jira: {site, email, token, project, issueType?} · linear: {apiKey, team}
//   DELETE /api/projects/:id/tracker
//   POST   /api/findings/:id/issue              send one finding (or return the issue it already has —
//                                                reopened, or commented on, when the team had closed it)
//   POST   /api/scans/:id/issues                send every open verified bug that has no issue yet

import { schema } from '@proov/db';
import { removeTracker, saveTracker, sendFindingIssue, sendOpenBugs, trackerFor, type FoundAgainIssue, type PublishIssue } from '@proov/pipeline';
import { checkTracker, createIssue, issueFoundAgain, trackerLabel, trackerProblem, type TrackerConfig } from '@proov/trackers';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { hideSecurityFor, isUuid, scanById, type ApiContext } from '../context.js';

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** The tracker setting from a request body, or a plain problem. */
function configFrom(b: Record<string, unknown>): TrackerConfig | { error: string } {
  const kind = b['kind'];
  const t: TrackerConfig | null =
    kind === 'github'
      ? { kind, token: str(b['token']), repo: str(b['repo']) }
      : kind === 'jira'
        ? { kind, site: str(b['site']).replace(/\/+$/, ''), email: str(b['email']), token: str(b['token']), project: str(b['project']).toUpperCase(), ...(str(b['issueType']) ? { issueType: str(b['issueType']) } : {}) }
        : kind === 'linear'
          ? { kind, apiKey: str(b['apiKey']), team: str(b['team']).toUpperCase() }
          : null;
  if (!t) return { error: 'choose GitHub, Jira or Linear' };
  const problem = trackerProblem(t);
  return problem ? { error: problem } : t;
}

const publish: PublishIssue = (config, issue) => createIssue(config as TrackerConfig, issue);
const foundAgain: FoundAgainIssue = (config, key, comment) => issueFoundAgain(config as TrackerConfig, key, comment);

export function registerTrackerRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const reportUrl = (scanId: string, findingId: string) => `${ctx.cfg.PUBLIC_BASE_URL}/#/scan/${scanId}/findings?f=${findingId}`;
  const project = async (id: string) => {
    if (!isUuid(id)) return null;
    const [p] = await ctx.db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, id));
    return p ?? null;
  };

  app.get('/api/projects/:id/tracker', async (req, reply) => {
    const p = await project((req.params as { id: string }).id);
    if (!p) return reply.code(404).send({ error: 'site not found' });
    return { tracker: await trackerFor(ctx.db, p.id) };
  });

  app.put('/api/projects/:id/tracker', async (req, reply) => {
    const p = await project((req.params as { id: string }).id);
    if (!p) return reply.code(404).send({ error: 'site not found' });
    const t = configFrom((req.body ?? {}) as Record<string, unknown>);
    if ('error' in t) return reply.code(400).send(t);
    const check = await checkTracker(t);
    if (!check.ok) return reply.code(400).send({ error: check.message });
    await saveTracker(ctx.db, ctx.vaultKey, p.id, t.kind, trackerLabel(t), t);
    await ctx.db.insert(schema.auditLog).values({ actorType: 'user', actorId: 'local', action: 'tracker.connect', target: p.id, meta: { kind: t.kind, label: trackerLabel(t) } });
    return { tracker: { kind: t.kind, label: trackerLabel(t) } };
  });

  app.delete('/api/projects/:id/tracker', async (req, reply) => {
    const p = await project((req.params as { id: string }).id);
    if (!p) return reply.code(404).send({ error: 'site not found' });
    await removeTracker(ctx.db, p.id);
    await ctx.db.insert(schema.auditLog).values({ actorType: 'user', actorId: 'local', action: 'tracker.disconnect', target: p.id });
    return { ok: true };
  });

  app.post('/api/findings/:id/issue', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const [f] = await ctx.db.select({ scanId: schema.findings.scanId }).from(schema.findings).where(eq(schema.findings.id, id));
    const scan = f ? await scanById(ctx, f.scanId) : null;
    if (!scan) return reply.code(404).send({ error: 'finding not found' });
    try {
      const out = await sendFindingIssue(ctx.db, ctx.vaultKey, id, publish, { hideSecurity: await hideSecurityFor(ctx, scan), reportUrl, foundAgain });
      if (!out.existing || out.followUp) await ctx.db.insert(schema.auditLog).values({ actorType: 'user', actorId: 'local', action: out.followUp ? `tracker.${out.followUp}` : 'tracker.send', target: id, meta: { key: out.key } });
      return out;
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });

  app.post('/api/scans/:id/issues', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const scan = await scanById(ctx, id);
    if (!scan) return reply.code(404).send({ error: 'scan not found' });
    const out = await sendOpenBugs(ctx.db, ctx.vaultKey, id, publish, { hideSecurity: await hideSecurityFor(ctx, scan), reportUrl, foundAgain });
    if (out.sent.length || out.reopened.length) await ctx.db.insert(schema.auditLog).values({ actorType: 'user', actorId: 'local', action: 'tracker.send-bulk', target: id, meta: { sent: out.sent.length, reopened: out.reopened.length } });
    return out;
  });
}

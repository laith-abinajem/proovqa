// Issue trackers: send findings to GitHub Issues, GitLab Issues, Jira or Linear.
//   GET    /api/projects/:id/tracker            what is connected (no secrets)
//   PUT    /api/projects/:id/tracker {kind, …}  connect: checked with the tracker before saving
//          github: {token, repo} · gitlab: {project, token, host?} · jira: {site, email, token, project, issueType?} · linear: {apiKey, team}
//          A team's own address (GitLab, Jira) must lead to a public machine: it is looked up first.
//   DELETE /api/projects/:id/tracker
//   POST   /api/findings/:id/issue              send one finding, on a person's click for that finding (or return
//                                                the issue it already has — reopened, or commented on, when the team
//                                                had closed it). There is no bulk send: a ticket is never created for
//                                                a finding nobody chose.

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { schema } from '@proov/db';
import { isPrivateOrReservedHost } from '@proov/safety';
import { removeTracker, saveTracker, sendFindingIssue, trackerFor, type FoundAgainIssue, type PublishIssue } from '@proov/pipeline';
import { checkTracker, createIssue, issueFoundAgain, trackerLabel, trackerProblem, type TrackerConfig } from '@proov/trackers';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { hideSecurityFor, isUuid, memberOf, orgFinding, orgProject, type ApiContext } from '../context.js';

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** The tracker setting from a request body, or a plain problem. */
function configFrom(b: Record<string, unknown>): TrackerConfig | { error: string } {
  const kind = b['kind'];
  const t: TrackerConfig | null =
    kind === 'github'
      ? { kind, token: str(b['token']), repo: str(b['repo']) }
      : kind === 'gitlab'
        ? { kind, host: (str(b['host']) || 'https://gitlab.com').replace(/\/+$/, ''), project: str(b['project']).replace(/^\/+|\/+$/g, ''), token: str(b['token']) }
        : kind === 'jira'
        ? { kind, site: str(b['site']).replace(/\/+$/, ''), email: str(b['email']), token: str(b['token']), project: str(b['project']).toUpperCase(), ...(str(b['issueType']) ? { issueType: str(b['issueType']) } : {}) }
        : kind === 'linear'
          ? { kind, apiKey: str(b['apiKey']), team: str(b['team']).toUpperCase() }
          : null;
  if (!t) return { error: 'choose GitHub, GitLab, Jira or Linear' };
  const problem = trackerProblem(t);
  return problem ? { error: problem } : t;
}

/** Why the team's own tracker address may not be called: it must lead to public machines only, or
 *  a token-carrying request could be sent into Proov's own network. Null when it may. */
export async function privateTrackerHost(t: TrackerConfig, resolve: (host: string) => Promise<string[]> = defaultResolve): Promise<string | null> {
  const address = t.kind === 'gitlab' ? t.host : t.kind === 'jira' ? t.site : null;
  if (!address) return null;
  const host = new URL(address).hostname.replace(/^\[|\]$/g, '');
  if (isPrivateOrReservedHost(host)) return 'that address is on a private network — Proov can only reach a tracker on the internet';
  if (isIP(host)) return null;
  let addrs: string[];
  try {
    addrs = await resolve(host);
  } catch {
    return `${host} could not be found — check the address`;
  }
  return addrs.some(isPrivateOrReservedHost) ? 'that address leads to a private network — Proov can only reach a tracker on the internet' : null;
}

const defaultResolve = async (host: string) => (await lookup(host, { all: true })).map((a) => a.address);

const publish: PublishIssue = (config, issue) => createIssue(config as TrackerConfig, issue);
const foundAgain: FoundAgainIssue = (config, key, comment, seenAt) => issueFoundAgain(config as TrackerConfig, key, comment, seenAt);

export function registerTrackerRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const reportUrl = (scanId: string, findingId: string) => `${ctx.cfg.PUBLIC_BASE_URL}/#/scan/${scanId}/findings?f=${findingId}`;
  const project = (req: FastifyRequest, id: string) => orgProject(ctx, req, id);

  app.get('/api/projects/:id/tracker', async (req, reply) => {
    const p = await project(req, (req.params as { id: string }).id);
    if (!p) return reply.code(404).send({ error: 'site not found' });
    return { tracker: await trackerFor(ctx.db, p.id) };
  });

  app.put('/api/projects/:id/tracker', async (req, reply) => {
    const p = await project(req, (req.params as { id: string }).id);
    if (!p) return reply.code(404).send({ error: 'site not found' });
    const t = configFrom((req.body ?? {}) as Record<string, unknown>);
    if ('error' in t) return reply.code(400).send(t);
    const closed = await privateTrackerHost(t, ctx.resolveHost);
    if (closed) return reply.code(400).send({ error: closed });
    const check = await checkTracker(t);
    if (!check.ok) return reply.code(400).send({ error: check.message });
    await saveTracker(ctx.db, ctx.vaultKey, p.id, t.kind, trackerLabel(t), t);
    await ctx.db.insert(schema.auditLog).values({ orgId: memberOf(req).orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action: 'tracker.connect', target: p.id, meta: { kind: t.kind, label: trackerLabel(t) } });
    return { tracker: { kind: t.kind, label: trackerLabel(t) } };
  });

  app.delete('/api/projects/:id/tracker', async (req, reply) => {
    const p = await project(req, (req.params as { id: string }).id);
    if (!p) return reply.code(404).send({ error: 'site not found' });
    await removeTracker(ctx.db, p.id);
    await ctx.db.insert(schema.auditLog).values({ orgId: memberOf(req).orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action: 'tracker.disconnect', target: p.id });
    return { ok: true };
  });

  app.post('/api/findings/:id/issue', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const scan = (await orgFinding(ctx, req, id))?.scan ?? null;
    if (!scan) return reply.code(404).send({ error: 'finding not found' });
    try {
      const out = await sendFindingIssue(ctx.db, ctx.vaultKey, id, publish, { hideSecurity: await hideSecurityFor(ctx, scan), reportUrl, foundAgain });
      if (!out.existing || out.followUp) await ctx.db.insert(schema.auditLog).values({ orgId: memberOf(req).orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action: out.followUp ? `tracker.${out.followUp}` : 'tracker.send', target: id, meta: { key: out.key } });
      return out;
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
  });
}

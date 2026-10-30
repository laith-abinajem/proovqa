// Recorded flows (packages/replay) — record one by clicking through the site, keep it, replay it.
//   POST   /api/projects/:id/recorder {role?}           start recording (verified sites only)
//   GET    /api/recorder/:sid                           where it is and the steps so far
//   GET    /api/recorder/:sid/screen.jpg                the page as the owner sees it
//   POST   /api/recorder/:sid/action {kind, …}          click {x, y} · type {text} · press {key} · choose {value} · goto {url} · expect {text} · undo {index?}
//   POST   /api/recorder/:sid/save {name}               keep the flow (ends the recording)
//   DELETE /api/recorder/:sid                           throw the recording away
//   GET    /api/projects/:id/flows                      the site's flows with their last replay
//   POST   /api/flows/:id/run                           replay now
//   DELETE /api/flows/:id
// Recording happens in a browser on the server; the owner drives it from the dashboard. One
// shared browser for every recording; a recording left idle for 10 minutes is closed.

import { BrowserSession } from '@proov/browser';
import { schema } from '@proov/db';
import { deleteFlow, getFlow, isVerified, listFlows, recordFlowRun, saveFlow, signedInState, siteContext } from '@proov/pipeline';
import { Recorder, replayFlow, type RecorderAnswer } from '@proov/replay';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isUuid, memberOf, orgProject, type ApiContext } from '../context.js';
import { sharedBrowser } from '../shared-browser.js';

const IDLE_MS = 10 * 60_000;
/** A recording ends after this however often it is looked at, and an organization keeps a few. */
const MAX_RECORDING_MS = 30 * 60_000;
const RECORDINGS_PER_ORG = 3;

interface Live {
  rec: Recorder;
  projectId: string;
  /** The organization that started it: no one else can see or drive it. */
  orgId: string;
  role?: string;
  usedAt: number;
  startedAt: number;
}

export function registerFlowRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const live = new Map<string, Live>();
  const browser = sharedBrowser(
    async () => {
      const b = new BrowserSession();
      await b.open();
      return b;
    },
    (b) => b.isConnected,
  );
  const shared = () => browser.get();
  const sweep = setInterval(() => {
    for (const [sid, l] of live) {
      if (Date.now() - l.usedAt > IDLE_MS || Date.now() - l.startedAt > MAX_RECORDING_MS) {
        live.delete(sid);
        void l.rec.close();
      }
    }
  }, 60_000);
  sweep.unref();
  app.addHook('onClose', async () => {
    clearInterval(sweep);
    for (const l of live.values()) await l.rec.close();
    await (await browser.take())?.close().catch((e: unknown) => console.warn(`[flows] closing the recorder browser failed: ${(e as Error).message}`));
  });

  const site = async (req: FastifyRequest, id: string, reply: FastifyReply) => {
    if (!isUuid(id)) return void reply.code(400).send({ error: 'bad id' });
    const p = await orgProject(ctx, req, id);
    if (!p?.origin || !/^https?:/.test(p.origin)) return void reply.code(404).send({ error: 'site not found' });
    return { id: p.id, origin: p.origin };
  };
  const recording = (req: FastifyRequest, sid: string, reply: FastifyReply) => {
    const l = live.get(sid);
    if (!l || l.orgId !== memberOf(req).orgId) return void reply.code(404).send({ error: 'this recording has ended — start a new one' });
    l.usedAt = Date.now();
    return l;
  };
  const state = async (l: Live) => {
    const s = await l.rec.screen();
    return { url: s.url, width: s.width, height: s.height, steps: l.rec.steps, summary: l.rec.summary };
  };
  // The browser context every recording and replay of this site runs in.
  const contextFor = async (projectId: string, origin: string, role: string | undefined) => {
    const site = await siteContext(ctx.db, projectId, origin, { vaultKey: ctx.vaultKey, trustTargets: ctx.cfg.LOCAL_DEV_TRUST_TARGETS });
    const b = await shared();
    if (!role) return { ok: true as const, opts: site.ctxOpts, b };
    const loggedIn = await signedInState(ctx.db, projectId, role, b, { vaultKey: ctx.vaultKey, inbox: ctx.inbox, ctxOpts: site.ctxOpts });
    return loggedIn ? { ok: true as const, opts: { ...site.ctxOpts, storageState: loggedIn }, b } : { ok: false as const };
  };

  app.post('/api/projects/:id/recorder', async (req, reply) => {
    const p = await site(req, (req.params as { id: string }).id, reply);
    if (!p) return reply;
    if (!ctx.cfg.LOCAL_DEV_TRUST_TARGETS && !(await isVerified(ctx.db, p.id))) return reply.code(403).send({ error: 'flows are recorded only on sites whose owner is verified' });
    const role = typeof (req.body as { role?: unknown } | undefined)?.role === 'string' ? (req.body as { role: string }).role : undefined;
    const orgId = memberOf(req).orgId;
    if ([...live.values()].filter((l) => l.orgId === orgId).length >= RECORDINGS_PER_ORG) return reply.code(429).send({ error: `at most ${RECORDINGS_PER_ORG} recordings at a time — save or close one first` });
    const c = await contextFor(p.id, p.origin, role);
    if (!c.ok) return reply.code(400).send({ error: `could not log in as "${role}" — check that test login in Logins` });
    const rec = await Recorder.start(c.b, p.origin, c.opts);
    const sid = randomUUID();
    const l: Live = { rec, projectId: p.id, orgId, usedAt: Date.now(), startedAt: Date.now(), ...(role ? { role } : {}) };
    live.set(sid, l);
    return { id: sid, ...(await state(l)) };
  });

  app.get('/api/recorder/:sid', async (req, reply) => {
    const l = recording(req, (req.params as { sid: string }).sid, reply);
    if (!l) return reply;
    return state(l);
  });

  app.get('/api/recorder/:sid/screen.jpg', async (req, reply) => {
    const l = recording(req, (req.params as { sid: string }).sid, reply);
    if (!l) return reply;
    const s = await l.rec.screen();
    return reply.type('image/jpeg').header('cache-control', 'no-store').send(Buffer.from(s.jpeg));
  });

  app.post('/api/recorder/:sid/action', async (req, reply) => {
    const l = recording(req, (req.params as { sid: string }).sid, reply);
    if (!l) return reply;
    const b = (req.body ?? {}) as { kind?: string; x?: unknown; y?: unknown; text?: unknown; key?: unknown; value?: unknown; url?: unknown; index?: unknown };
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    let answer: RecorderAnswer = {};
    try {
      switch (b.kind) {
        case 'click':
          if (typeof b.x !== 'number' || typeof b.y !== 'number') return reply.code(400).send({ error: 'x and y are required' });
          answer = await l.rec.click(b.x, b.y);
          break;
        case 'type':
          answer = await l.rec.type(str(b.text).slice(0, 500));
          break;
        case 'press':
          if (b.key !== 'Enter' && b.key !== 'Tab' && b.key !== 'Escape') return reply.code(400).send({ error: 'key must be Enter, Tab or Escape' });
          answer = await l.rec.press(b.key);
          break;
        case 'choose':
          answer = await l.rec.choose(str(b.value));
          break;
        case 'goto':
          answer = await l.rec.goto(str(b.url));
          break;
        case 'expect':
          answer = await l.rec.expectText(str(b.text).trim().slice(0, 200));
          break;
        case 'undo':
          l.rec.undo(typeof b.index === 'number' ? b.index : undefined);
          break;
        default:
          return reply.code(400).send({ error: 'unknown action' });
      }
    } catch (e) {
      answer = { message: `That did not work: ${(e as Error).message.split('\n')[0]}` };
    }
    return { ...answer, ...(await state(l)) };
  });

  app.post('/api/recorder/:sid/save', async (req, reply) => {
    const sid = (req.params as { sid: string }).sid;
    const l = recording(req, sid, reply);
    if (!l) return reply;
    const name = String((req.body as { name?: unknown } | undefined)?.name ?? '').trim();
    if (!name) return reply.code(400).send({ error: 'give the flow a name' });
    if (!l.rec.steps.length) return reply.code(400).send({ error: 'the flow has no steps yet' });
    const flow = await saveFlow(ctx.db, l.projectId, { name, startUrl: l.rec.startUrl, steps: l.rec.steps, ...(l.role ? { role: l.role } : {}) });
    live.delete(sid);
    await l.rec.close();
    await ctx.db.insert(schema.auditLog).values({ orgId: memberOf(req).orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action: 'flow.create', target: flow.id, meta: { name } });
    return flow;
  });

  app.delete('/api/recorder/:sid', async (req) => {
    const sid = (req.params as { sid: string }).sid;
    const l = live.get(sid);
    if (!l || l.orgId !== memberOf(req).orgId) return { ok: true };
    live.delete(sid);
    await l?.rec.close();
    return { ok: true };
  });

  app.get('/api/projects/:id/flows', async (req, reply) => {
    const p = await site(req, (req.params as { id: string }).id, reply);
    if (!p) return reply;
    return listFlows(ctx.db, p.id);
  });

  app.post('/api/flows/:id/run', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const f = await getFlow(ctx.db, id);
    if (!f || !(await orgProject(ctx, req, f.projectId))) return reply.code(404).send({ error: 'flow not found' });
    const c = await contextFor(f.projectId, f.startUrl, f.role);
    if (!c.ok) return reply.code(400).send({ error: `could not log in as "${f.role}" — check that test login in Logins` });
    // A replay from the dashboard writes nothing: sending test data is a scan permission.
    const context = await c.b.newContext(c.opts);
    try {
      const r = await replayFlow(context, f, { allowWrites: false });
      const summary = await recordFlowRun(ctx.db, f.id, r);
      return { ...summary, ...(r.shot ? { shot: `data:image/jpeg;base64,${Buffer.from(r.shot).toString('base64')}` } : {}) };
    } finally {
      await context.close().catch(() => {});
    }
  });

  app.delete('/api/flows/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const f = await getFlow(ctx.db, id);
    if (!f || !(await orgProject(ctx, req, f.projectId))) return reply.code(404).send({ error: 'flow not found' });
    return (await deleteFlow(ctx.db, id)) ? { ok: true } : reply.code(404).send({ error: 'flow not found' });
  });
}

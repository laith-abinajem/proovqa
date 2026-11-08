// The API and dashboard as one Fastify app, built from its context (config, database, storage,
// vault) so tests can drive it with app.inject. server.ts loads the config, builds it, starts the
// embedded worker and listens.
//   GET  /                                  dashboard (apps/web build)
//   POST /api/scans {target,maxPages,...}   queue a scan -> {scanId}
//   GET  /api/scans                          recent scans (with live progress)
//   GET  /api/scans/:id                      scan detail: verdict, scores, checklist, findings, pages
//   POST /api/scans/:id/stop                 ends a scan early; one running keeps what it found
//   GET  /api/scans/:id/report               HTML report (?lang=en|ar&mode=developer|owner)
//   GET  /api/scans/:id/report.pdf           PDF report (same query)
//   PATCH /api/findings/:id {customerStatus} review action -> verdict recomputed
//   GET  /api/projects                       projects + verification status
//   GET  /api/projects/:id/verification      token + instructions
//   POST /api/projects/:id/verify {method}   check meta tag / file / DNS TXT
//   GET  /api/issues                         open issues: latest finished scan of every site
//   GET  /api/page-results/:id/evidence      console + network of one tested page
//   GET  /api/patterns                       recurring issues across scans
//   GET  /artifacts/*                        screenshots from object storage
//   GET  /bot                                ProovBot identity page (user agent, robots.txt, allowlisting)
// More routes: routes/exports.ts (JSON, JUnit, fix prompts, evidence zip), routes/share.ts
// (expiring share links), routes/monitors.ts (scheduled monitoring), routes/preview.ts (plan preview),
// routes/logins.ts (test logins of a site), routes/access.ts (bypass header, staging password),
// routes/trackers.ts (GitHub Issues, Jira, Linear).

import { AsyncLocalStorage } from 'node:async_hooks';
import { resolveTxt } from 'node:dns/promises';
import fastifyStatic from '@fastify/static';
import { orgScoped, schema, type Db } from '@proov/db';
import { grade, overallScore, PLANS } from '@proov/core';
import type { Notifier } from '@proov/notify';
import { requestStop, buildReportData, changeContextFrom, cleanupScan, contextsOf, countJudgement, isVerified, listLogins, PlanLimitError, queueScan, recomputeVerdict, trackerFor, usageOf, withArabicForms, type ScanOptions } from '@proov/pipeline';
import { renderReportHtml, type ReportLang, type ReportMode } from '@proov/report';
import { generateToken } from '@proov/verify';
import { and, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import Fastify, { type FastifyInstance } from 'fastify';
import { chromium, type Browser } from 'playwright';
import { artifactPath as art, BROWSER_BUSY, cleanTarget, embeddedAssetSrc, hideSecurityFor, isUuid, keyMember, memberOf, orgFinding, orgProject, orgScan, sessionMember, takeBrowserSlot, type ApiContext } from './context.js';
import { appIndexHtml, BOT_HTML, WEB_DIST } from './dashboard.js';
import { registerAccessRoutes } from './routes/access.js';
import { registerAppBriefRoutes } from './routes/app-brief.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerExportRoutes } from './routes/exports.js';
import { registerKeyRoutes } from './routes/keys.js';
import { registerFlowRoutes } from './routes/flows.js';
import { registerLoginRoutes } from './routes/logins.js';
import { registerMonitorRoutes } from './routes/monitors.js';
import { registerPreviewRoutes } from './routes/preview.js';
import { registerShareRoutes } from './routes/share.js';
import { registerMcpRoutes } from './routes/mcp.js';
import { registerLessonRoutes } from './routes/lessons.js';
import { registerMissedRoutes } from './routes/missed.js';
import { registerTeamRoutes } from './routes/team.js';
import { registerTicketTriggerRoutes, TICKET_HOOK_ROUTE } from './routes/ticket-triggers.js';
import { registerTrackerRoutes } from './routes/trackers.js';
import { sharedBrowser } from './shared-browser.js';
import { guardedFetch, isOnSite, readCappedText } from '@proov/safety';
import { metaContents } from '@proov/profiler';

/** Routes open without signing in: health, sign-in itself, the README badge (a verdict and a grade,
 *  nothing else) and the page a share link opens (outside /api). */
export const PUBLIC_ROUTES = new Set([
  '/api/health',
  ...['signup', 'verify', 'signin', 'signout', 'forgot', 'reset', 'me', 'invite', 'join', 'two-step/verify'].map((r) => `/api/auth/${r}`),
  '/api/projects/:id/badge.svg',
  TICKET_HOOK_ROUTE,
]);

/** A person's own changes — joining a team, switching organization, leaving — which a viewer may
 *  make too: the viewer rule is about the organization's data, not about the person. */
export const PERSONAL_ROUTES = new Set(['/api/auth/accept', '/api/auth/switch', '/api/auth/leave', '/api/auth/sessions/:id', '/api/auth/sessions/end-others', '/api/auth/two-step/setup', '/api/auth/two-step/enable', '/api/auth/two-step/disable']);

/** The app, every route it registered (app.test.ts checks each one needs a sign-in), and what it
 *  holds open (the PDF browser), to close on shutdown. */
export async function buildApp(base: Omit<ApiContext, 'systemDb'>, alerts: Notifier): Promise<{ app: FastifyInstance; routes: { method: string; url: string }[]; close: () => Promise<void> }> {
  // The caller's handle is the owner's (no row-level security); routes get, as ctx.db, the
  // handle of the organization signed in for the request (set in preHandler below).
  const system = base.db;
  const scope = new AsyncLocalStorage<Db>();
  const scopedByOrg = new Map<string, Db>();
  const ctx: ApiContext = {
    ...base,
    systemDb: system,
    db: new Proxy({} as Db, {
      get(_target, prop) {
        const current = scope.getStore();
        if (!current) throw new Error("ctx.db was used outside a signed-in request — work that is not one organization's uses ctx.systemDb");
        const value = Reflect.get(current, prop, current) as unknown;
        return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(current) : value;
      },
    }),
  };
  const { cfg, db, storage, vaultKey, inbox } = ctx;
  const app = Fastify({ logger: false, bodyLimit: 1_000_000, trustProxy: cfg.TRUST_PROXY });
  const routes: { method: string; url: string }[] = [];
  app.addHook('onRoute', (r) => {
    for (const method of [r.method].flat()) routes.push({ method, url: r.url });
  });

  // Security headers on everything we serve (we must pass our own scanner).
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'strict-origin-when-cross-origin');
    reply.header('x-frame-options', 'DENY');
    reply.header(
      'content-security-policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
    );
    return payload;
  });

  // Sign-in check: every /api and /artifacts route needs a member of an organization, except
  // these. Everything a route reads or writes is then inside that organization (orgProject,
  // orgScan, orgFinding); app.test.ts sends every registered route a request with no sign-in.
  const origin = new URL(cfg.PUBLIC_BASE_URL).origin;
  // Decided on the route the router matched, not on the raw address: the router decodes "%61pi" to
  // "api", so a check on the raw path could be stepped round.
  app.addHook('onRequest', async (req, reply) => {
    const route = req.routeOptions.url;
    if (route === undefined) return; // no such route: answered 404, nothing read
    if (!route.startsWith('/api/') && !route.startsWith('/artifacts/')) return; // the dashboard shell, its assets, /bot, /share
    if (PUBLIC_ROUTES.has(route)) return;
    const member = (await sessionMember(ctx, req)) ?? (await keyMember(ctx, req));
    if (!member) return reply.code(401).send({ error: 'sign in first, or send an API key (Authorization: Bearer proov_…)' });
    if (member.via === 'session' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      // A cookie goes with any request the browser sends; a change must come from the dashboard itself.
      const from = req.headers.origin;
      if (from && from !== origin) return reply.code(403).send({ error: 'this request did not come from the Proov dashboard' });
      if (member.role === 'viewer' && !PERSONAL_ROUTES.has(route)) return reply.code(403).send({ error: 'viewers can look, not change' });
    }
    req.member = member;
  });
  // From here to the reply, ctx.db is the signed-in organization's handle (row-level security).
  // Set after the body is read, so the handler and everything it awaits run inside it.
  app.addHook('preHandler', (req, _reply, done) => {
    if (!req.member) return done();
    let scoped = scopedByOrg.get(req.member.orgId);
    if (!scoped) {
      scoped = orgScoped(system, req.member.orgId);
      scopedByOrg.set(req.member.orgId, scoped);
    }
    scope.run(scoped, done);
  });

  // The dashboard (apps/web): index.html at "/", hashed bundles under /assets/ (cached for a year).
  app.get('/', async (_req, reply) => reply.type('text/html').header('cache-control', 'no-cache').send(appIndexHtml()));
  void app.register(fastifyStatic, { root: `${WEB_DIST}/assets`, prefix: '/assets/', maxAge: '365d', immutable: true });
  app.get('/bot', async (_req, reply) => reply.type('text/html').send(BOT_HTML));
  app.get('/api/health', async () => {
    // Public: says whether storage answers, never why not (the reason goes to the server log).
    const storageOk = await storage.check().then(
      () => true,
      (e: unknown) => {
        console.error(`[health] storage does not answer: ${(e as Error).message}`);
        return false;
      },
    );
    return { ok: storageOk, trust: cfg.LOCAL_DEV_TRUST_TARGETS, ai: !!cfg.ANTHROPIC_API_KEY, storage: storageOk ? 'ok' : 'down' };
  });

  // ---- scans ---------------------------------------------------------------------------------
  app.post('/api/scans', async (req, reply) => {
    const b = (req.body ?? {}) as { target?: string; maxPages?: number; maxFullPages?: number; envType?: string; browser?: boolean; lightBrowser?: boolean; logins?: boolean; roles?: unknown; engines?: unknown; forms?: boolean; submitForms?: boolean; concurrency?: { sessions?: unknown }; writeTogether?: boolean; rateLimits?: boolean; onlyPage?: boolean; change?: unknown; journeys?: boolean };
    const t = cleanTarget(b.target, { localFiles: cfg.LOCAL_DEV_TRUST_TARGETS });
    if ('error' in t) return reply.code(400).send(t);
    const target = t.target;
    const options: ScanOptions = {};
    // A change to test (a summary, a ticket, the diff): the scan plans and runs checks for it.
    if (b.change !== undefined && !/^https?:\/\//i.test(target)) return reply.code(400).send({ error: 'a change can be tested on a website address only' });
    const change = /^https?:\/\//i.test(target) ? changeContextFrom(b.change, new URL(target).origin) : null;
    if (change && 'error' in change) return reply.code(400).send(change);
    if (change) options.change = change;
    if (b.maxPages) options.maxPages = Math.min(Math.max(1, Number(b.maxPages)), 500);
    if (b.maxFullPages) options.maxFullPages = Math.min(Math.max(0, Number(b.maxFullPages)), 50);
    if (b.onlyPage === true) {
      // The given address alone: as a visitor, and with each test login.
      options.onlyPage = true;
      options.maxPages = 1;
    }
    if (b.envType === 'test') options.envType = 'test';
    if (b.browser === false) options.browser = false;
    if (b.lightBrowser === false) options.lightBrowser = false;
    if (b.logins === false) options.logins = false;
    if (Array.isArray(b.roles)) options.roles = b.roles.filter((r): r is string => typeof r === 'string').slice(0, 20);
    if (b.forms === false) options.forms = false;
    if (b.submitForms === true) options.submitForms = true;
    if (b.writeTogether === true) options.writeTogether = true;
    if (b.rateLimits === true) options.rateLimits = true;
    if (b.journeys === false) options.journeys = false;
    if (typeof b.concurrency?.sessions === 'number' && Number.isFinite(b.concurrency.sessions)) options.concurrency = { sessions: Math.max(2, Math.min(25, Math.round(b.concurrency.sessions))) };
    if (Array.isArray(b.engines)) options.engines = [...new Set(b.engines.filter((e): e is 'webkit' | 'firefox' => e === 'webkit' || e === 'firefox'))];
    try {
      return await queueScan(db, target, options, { orgId: memberOf(req).orgId });
    } catch (e) {
      if (e instanceof PlanLimitError) return reply.code(402).send({ error: e.message });
      throw e;
    }
  });

  // The plans a customer can be on, cheapest first (Internal is Proov's own and never listed).
  app.get('/api/plans', async () => Object.values(PLANS).filter((p) => p.id !== 'internal'));

  // This month's use against the plan (packages/core/src/plans.ts).
  app.get('/api/usage', async (req) => {
    const u = await usageOf(db, memberOf(req).orgId);
    return { ...u, aiUsd: Math.round(u.aiUsd * 100) / 100 };
  });

  app.get('/api/scans', async (req) => {
    const rows = await db
      .select({
        id: schema.scans.id,
        status: schema.scans.status,
        verdict: schema.scans.verdict,
        target: schema.scans.target,
        progress: schema.scans.progress,
        error: schema.scans.error,
        createdAt: schema.scans.createdAt,
        finishedAt: schema.scans.finishedAt,
        coverage: schema.scans.coverage,
        scores: schema.scans.scores,
        startedAt: schema.scans.startedAt,
        projectId: schema.scans.projectId,
        projectName: schema.projects.name,
      })
      .from(schema.scans)
      .innerJoin(schema.projects, eq(schema.projects.id, schema.scans.projectId))
      .where(eq(schema.projects.orgId, memberOf(req).orgId))
      .orderBy(desc(schema.scans.createdAt))
      .limit(40);
    const ids = rows.map((r) => r.id);
    const counts = ids.length
      ? await db
          .select({ scanId: schema.findings.scanId, type: schema.findings.type, n: sql<number>`count(*)::int` })
          .from(schema.findings)
          .where(inArray(schema.findings.scanId, ids))
          .groupBy(schema.findings.scanId, schema.findings.type)
      : [];
    return rows.map((r) => {
      const c = counts.filter((x) => x.scanId === r.id);
      const cov = (r.coverage ?? {}) as Record<string, unknown>;
      return {
        ...r,
        target: r.target ?? r.projectName,
        bugs: c.find((x) => x.type === 'bug')?.n ?? 0,
        total: c.reduce((s, x) => s + x.n, 0),
        pagesTested: cov['pagesTested'] ?? null,
        score: overallScore(r.scores),
      };
    });
  });

  app.get('/api/scans/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const scan = await orgScan(ctx, req, id);
    if (!scan) return reply.code(404).send({ error: 'not found' });
    if (scan.status !== 'done') return { scan, findings: [], pages: [] };
    const data = await buildReportData(db, id, { assetSrc: art, hideSecurity: await hideSecurityFor(ctx, scan), recommended: false });
    // The site's last 5 finished scans (newest last), for the history squares.
    const history = (
      await db
        .select({ id: schema.scans.id, verdict: schema.scans.verdict, scores: schema.scans.scores, createdAt: schema.scans.createdAt })
        .from(schema.scans)
        .where(and(eq(schema.scans.projectId, scan.projectId), eq(schema.scans.status, 'done'), lte(schema.scans.createdAt, scan.createdAt)))
        .orderBy(desc(schema.scans.createdAt))
        .limit(5)
    )
      .reverse()
      .map((h) => ({ id: h.id, verdict: h.verdict, score: overallScore(h.scores), createdAt: h.createdAt }));
    const tracker = await trackerFor(db, scan.projectId);
    return { scan: { ...scan, coverage: withArabicForms(scan.coverage) }, findings: data?.findings ?? [], pages: data?.pages ?? [], fixed: data?.fixed ?? [], securityHidden: data?.securityHidden ?? 0, todos: data?.todos ?? [], change: data?.change ?? null, journeys: data?.journeys ?? null, history, tracker };
  });

  /** A report; for the PDF the screenshots are embedded, since the browser printing it is not signed in. */
  async function reportHtml(scan: typeof schema.scans.$inferSelect, lang: ReportLang, mode: ReportMode, embedded: boolean, theme: 'dark' | 'light') {
    const data = await buildReportData(db, scan.id, { assetSrc: embedded ? embeddedAssetSrc(ctx) : art, hideSecurity: await hideSecurityFor(ctx, scan) });
    return data ? renderReportHtml(data, lang, { mode, theme }) : null;
  }

  const q = (req: { query: unknown }) => {
    const x = req.query as { lang?: string; mode?: string; theme?: string };
    return {
      lang: (x.lang === 'ar' ? 'ar' : 'en') as ReportLang,
      mode: (x.mode === 'owner' ? 'owner' : 'developer') as ReportMode,
      theme: (x.theme === 'light' ? 'light' : 'dark') as 'dark' | 'light',
    };
  };

  app.get('/api/scans/:id/report', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const { lang, mode, theme } = q(req);
    const scan = await orgScan(ctx, req, id);
    const html = scan ? await reportHtml(scan, lang, mode, false, theme) : null;
    if (!html) return reply.code(404).send({ error: 'scan not found' });
    return reply.type('text/html').send(html);
  });

  const pdfBrowser = sharedBrowser(() => chromium.launch({ headless: true, chromiumSandbox: true }), (b) => b.isConnected());
  app.get('/api/scans/:id/report.pdf', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const { lang, mode } = q(req);
    const scan = await orgScan(ctx, req, id);
    const html = scan ? await reportHtml(scan, lang, mode, true, 'light') : null;
    if (!html) return reply.code(404).send({ error: 'scan not found' });
    const printer = await (await pdfBrowser.get()).newContext({ javaScriptEnabled: false });
    try {
      // The report carries its pictures inside it and runs no script: the printer may ask nothing of any network.
      await printer.route('**/*', (route) => route.abort('blockedbyclient'));
      const page = await printer.newPage();
      await page.setContent(html, { waitUntil: 'networkidle', timeout: 60_000 });
      const pdf = await page.pdf({ format: 'A4', printBackground: true, margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' } });
      return reply
        .type('application/pdf')
        .header('content-disposition', `inline; filename="proov-${mode}-${lang}-${id.slice(0, 8)}.pdf"`)
        .send(Buffer.from(pdf));
    } finally {
      await printer.close();
    }
  });

  // ---- review actions ---------------------------------------------------------------------------
  // Delete the test records this scan's forms created (only marked records with their own
  // address; see packages/pipeline/src/cleanup.ts).
  app.post('/api/scans/:id/stop', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    if (!(await orgScan(ctx, req, id))) return reply.code(404).send({ error: 'scan not found' });
    return { result: await requestStop(db, id) };
  });

  app.post('/api/scans/:id/cleanup', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    if (!(await orgScan(ctx, req, id))) return reply.code(404).send({ error: 'scan not found' });
    const release = takeBrowserSlot();
    if (!release) return reply.code(429).send({ error: BROWSER_BUSY });
    try {
      return await cleanupScan(id, { db, vaultKey, trustTargets: cfg.LOCAL_DEV_TRUST_TARGETS, ...(inbox ? { inbox } : {}) });
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    } finally {
      release();
    }
  });

  app.patch('/api/findings/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const b = (req.body ?? {}) as { customerStatus?: string };
    const allowed = ['open', 'disputed', 'accepted-risk', 'wont-fix'] as const;
    const status = allowed.find((s) => s === b.customerStatus);
    if (!status) return reply.code(400).send({ error: `customerStatus must be one of ${allowed.join(', ')}` });
    const found = await orgFinding(ctx, req, id);
    if (!found) return reply.code(404).send({ error: 'not found' });
    const before = found.finding.customerStatus;
    const [f] = await db.update(schema.findings).set({ customerStatus: status }).where(eq(schema.findings.id, id)).returning();
    if (!f) return reply.code(404).send({ error: 'not found' });
    // The shared counts follow each finding's current judgement: a change moves its one count from
    // the old status to the new, so saving or toggling cannot pile counts up.
    if (f.ruleId && before !== status) {
      const side = (s: string): 'rejected' | 'approved' | null => (s === 'disputed' ? 'rejected' : s === 'accepted-risk' || s === 'wont-fix' ? 'approved' : null);
      const [from, to] = [side(before), side(status)];
      const P = schema.issuePatterns;
      if (from && from !== to) await db.update(P).set({ [from]: sql`greatest(${P[from]} - 1, 0)` }).where(eq(P.ruleId, f.ruleId));
      if (to && from !== to) await db.update(P).set({ [to]: sql`${P[to]} + 1` }).where(eq(P.ruleId, f.ruleId));
      // And per kind of site (platform, profile): what "not a bug here" lessons learn from.
      const [scanOf] = await db.select({ profile: schema.scans.profile }).from(schema.scans).where(eq(schema.scans.id, f.scanId));
      await countJudgement(db, f.ruleId, contextsOf(scanOf?.profile as { platform?: string | null; primary?: string | null } | null), from, to);
    }
    await db.insert(schema.auditLog).values({ orgId: memberOf(req).orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action: 'finding.status', target: id, meta: { status } });
    await recomputeVerdict(db, f.scanId);
    const [scan] = await db.select({ verdict: schema.scans.verdict, reasons: schema.scans.verdictReasons }).from(schema.scans).where(eq(schema.scans.id, f.scanId));
    return { ok: true, verdict: scan?.verdict, reasons: scan?.reasons };
  });

  // ---- projects & verification -------------------------------------------------------------------
  app.get('/api/projects', async (req) => {
    const projects = await db.select().from(schema.projects).where(eq(schema.projects.orgId, memberOf(req).orgId)).orderBy(desc(schema.projects.createdAt));
    const out = [];
    for (const p of projects) {
      const [last] = await db
        .select({ id: schema.scans.id, verdict: schema.scans.verdict, status: schema.scans.status, createdAt: schema.scans.createdAt })
        .from(schema.scans)
        .where(eq(schema.scans.projectId, p.id))
        .orderBy(desc(schema.scans.createdAt))
        .limit(1);
      const logins = (await listLogins(db, p.id)).map((l) => ({ role: l.role, lastOk: l.lastOk }));
      const [access] = await db.select().from(schema.siteAccess).where(eq(schema.siteAccess.projectId, p.id));
      out.push({
        id: p.id,
        name: p.name,
        origin: p.origin,
        verified: await isVerified(db, p.id),
        lastScan: last ?? null,
        logins,
        access: { bypassHeader: !!access?.bypassSecret, stagingPassword: !!access?.basicAuth },
        tracker: (await trackerFor(db, p.id))?.label ?? null,
      });
    }
    return out;
  });

  // A badge for the site's README or footer: the latest finished scan's verdict and grade (nothing
  // else — no findings, no security details).
  const BADGE = { ready: ['ready', '#1f9d63'], 'ready-with-risks': ['ready with risks', '#c98a00'], 'not-ready': ['not ready', '#d6455d'] } as const;
  const textWidth = (t: string) => Math.round(t.length * 6.4 + 12);
  app.get('/api/projects/:id/badge.svg', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    // Public (a README badge): read with the owner's handle — a verdict and a grade, nothing else.
    const [last] = await ctx.systemDb
      .select({ verdict: schema.scans.verdict, scores: schema.scans.scores })
      .from(schema.scans)
      .where(and(eq(schema.scans.projectId, id), eq(schema.scans.status, 'done')))
      .orderBy(desc(schema.scans.finishedAt))
      .limit(1);
    const v = last?.verdict ? BADGE[last.verdict as keyof typeof BADGE] : null;
    const g = last ? grade(overallScore(last.scores as Record<string, number | null> | null)) : null;
    const right = v ? `${v[0]}${g ? ` · ${g}` : ''}` : 'not scanned';
    const color = v?.[1] ?? '#6b7280';
    const lw = textWidth('Proov');
    const rw = textWidth(right);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${lw + rw}" height="20" role="img" aria-label="Proov: ${right}"><title>Proov: ${right}</title><rect width="${lw}" height="20" rx="3" fill="#111"/><rect x="${lw}" width="${rw}" height="20" rx="3" fill="${color}"/><rect x="${lw}" width="4" height="20" fill="${color}"/><g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle"><text x="${lw / 2}" y="14">Proov</text><text x="${lw + rw / 2}" y="14">${right}</text></g></svg>`;
    return reply.type('image/svg+xml').header('cache-control', 'public, max-age=300').send(svg);
  });

  async function verificationRow(projectId: string) {
    const [p] = await db.select().from(schema.projects).where(eq(schema.projects.id, projectId));
    if (!p?.origin || !/^https?:/.test(p.origin)) return null;
    const host = new URL(p.origin).hostname;
    let [v] = await db.select().from(schema.domainVerifications).where(eq(schema.domainVerifications.projectId, projectId)).orderBy(desc(schema.domainVerifications.createdAt)).limit(1);
    if (!v) {
      [v] = await db.insert(schema.domainVerifications).values({ projectId, host, method: 'meta', token: generateToken() }).returning();
    }
    return { project: p, v: v!, host };
  }

  app.get('/api/projects/:id/verification', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    if (!(await orgProject(ctx, req, id))) return reply.code(404).send({ error: 'site not found' });
    const r = await verificationRow(id);
    if (!r) return reply.code(400).send({ error: 'only websites (http/https) can be verified' });
    return {
      host: r.host,
      token: r.v.token,
      verifiedAt: r.v.verifiedAt,
      lastCheckedAt: r.v.lastCheckedAt,
      lastResult: r.v.lastResult,
      methods: {
        meta: `<meta name="proov-verification" content="${r.v.token}"> inside <head> of ${r.project.origin}/`,
        file: `${r.project.origin}/.well-known/proov-verification.txt containing ${r.v.token}`,
        dns: `TXT record on ${r.host}: proov-verification=${r.v.token}`,
      },
    };
  });

  app.post('/api/projects/:id/verify', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const method = ((req.body ?? {}) as { method?: string }).method;
    if (method !== 'meta' && method !== 'file' && method !== 'dns') return reply.code(400).send({ error: 'method must be meta, file or dns' });
    if (!(await orgProject(ctx, req, id))) return reply.code(404).send({ error: 'site not found' });
    const r = await verificationRow(id);
    if (!r) return reply.code(400).send({ error: 'only websites can be verified' });
    const origin = r.project.origin!;
    const get = guardedFetch({ allowPrivate: cfg.LOCAL_DEV_TRUST_TARGETS });
    let ok = false;
    let detail = '';
    try {
      if (method === 'meta') {
        // The home page may move to www or https on the same site; a tag on another site proves nothing about this one.
        const open = (u: string) => get(u, { redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { 'user-agent': cfg.SCANNER_USER_AGENT } });
        let at = `${origin}/`;
        let res = await open(at);
        for (let hop = 0; res.status >= 300 && res.status < 400; hop++) {
          const location = res.headers.get('location');
          if (!location) break;
          if (hop === 5) throw new Error('the home page redirects more than 5 times');
          const next = new URL(location, at).toString();
          if (!isOnSite(next, origin)) throw new Error(`the home page sends visitors to ${new URL(next).host}, another site: put the tag on ${origin}/ itself`);
          at = next;
          res = await open(at);
        }
        ok = metaContents((await readCappedText(res, 300_000)).text, 'proov-verification').includes(r.v.token);
        detail = ok ? 'meta tag found in <head>' : 'meta tag not found in the root page <head>';
      } else if (method === 'file') {
        const res = await get(origin + '/.well-known/proov-verification.txt', { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
        ok = res.status === 200 && (await readCappedText(res, 10_000)).text.includes(r.v.token);
        detail = ok ? 'file found' : `file not found at the exact path (HTTP ${res.status}, redirects not allowed)`;
      } else {
        const txt = (await resolveTxt(r.host)).map((x) => x.join(''));
        ok = txt.includes(`proov-verification=${r.v.token}`);
        detail = ok ? 'TXT record found' : 'TXT record not found (DNS can take a few minutes)';
      }
    } catch (e) {
      detail = (e as Error).message;
    }
    // Active testing also requires HTTPS with a valid certificate.
    if (ok && !origin.startsWith('https://')) {
      ok = false;
      detail = 'verification found, but active testing requires HTTPS';
    }
    await db
      .update(schema.domainVerifications)
      .set({ method, lastCheckedAt: new Date(), lastResult: ok, ...(ok ? { verifiedAt: new Date() } : {}) })
      .where(eq(schema.domainVerifications.id, r.v.id));
    await db.insert(schema.auditLog).values({ orgId: memberOf(req).orgId, actorType: 'user', actorId: memberOf(req).userId ?? 'api-key', action: 'domain.verify', target: id, meta: { method, ok } });
    return { ok, detail };
  });

  // Console + network evidence of one tested page (fetched on demand: it can be large).
  app.get('/api/page-results/:id/evidence', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
    const [row] = await db.select({ evidence: schema.pageResults.evidence, scanId: schema.pageResults.scanId }).from(schema.pageResults).where(eq(schema.pageResults.id, id));
    if (!row || !(await orgScan(ctx, req, row.scanId))) return reply.code(404).send({ error: 'not found' });
    return row.evidence ?? { console: [], network: [] };
  });

  // Open issues across every site: the findings of each site's latest finished scan.
  app.get('/api/issues', async (req) => {
    const latest = await db.execute(sql`
      SELECT DISTINCT ON (s.project_id) s.id, s.project_id, s.target, s.finished_at
      FROM scans s JOIN projects p ON p.id = s.project_id
      WHERE s.status = 'done' AND p.org_id = ${memberOf(req).orgId}
      ORDER BY s.project_id, s.finished_at DESC NULLS LAST
    `);
    const rows = latest as unknown as { id: string; project_id: string; target: string; finished_at: string }[];
    const out = [];
    for (const r of rows) {
      const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, r.id));
      if (!scan) continue;
      const data = await buildReportData(db, r.id, { assetSrc: art, hideSecurity: await hideSecurityFor(ctx, scan), recommended: false });
      for (const f of data?.findings ?? []) out.push({ ...f, scanId: r.id, site: r.target, scannedAt: r.finished_at });
    }
    return out;
  });

  // The counts are Proov's experience across every site; the rules listed are the ones found on
  // the caller's own sites, named by their own findings — no customer's text reaches another.
  app.get('/api/patterns', async (req) => {
    const rows = await db
      .selectDistinctOn([schema.findings.ruleId], {
        ruleId: schema.issuePatterns.ruleId,
        category: schema.issuePatterns.category,
        severity: schema.issuePatterns.severity,
        title: schema.findings.title,
        sitesSeen: schema.issuePatterns.sitesSeen,
        occurrences: schema.issuePatterns.occurrences,
        approved: schema.issuePatterns.approved,
        rejected: schema.issuePatterns.rejected,
      })
      .from(schema.findings)
      .innerJoin(schema.issuePatterns, eq(schema.issuePatterns.ruleId, schema.findings.ruleId))
      .innerJoin(schema.scans, eq(schema.scans.id, schema.findings.scanId))
      .innerJoin(schema.projects, eq(schema.projects.id, schema.scans.projectId))
      .where(and(eq(schema.projects.orgId, memberOf(req).orgId), eq(schema.findings.type, 'bug')))
      .orderBy(schema.findings.ruleId, desc(schema.findings.createdAt));
    return rows
      .map((r) => ({ ...r, title: r.title.replace(/ \(\d+ pages\)$/, '') }))
      .sort((a, b) => b.sitesSeen - a.sitesSeen || b.occurrences - a.occurrences)
      .slice(0, 50);
  });

  // ---- artifacts --------------------------------------------------------------------------------
  app.get('/artifacts/*', async (req, reply) => {
    const key = (req.params as { '*': string })['*'];
    // Only the keys Proov writes: page and finding screenshots, and the after-login screenshot.
    const allowed =
      /^scans\/[0-9a-f-]{36}\/(pages|findings|forms)\/[\w.-]+\.jpg$/i.test(key) || /^scans\/[0-9a-f-]{36}\/evidence\/\d+(\.webm|-trace\.zip)$/i.test(key) || /^logins\/[0-9a-f-]{36}\/landing\.jpg$/i.test(key);
    if (!allowed) return reply.code(400).send({ error: 'bad key' });
    // Only the caller's organization's: a scan's files by its scan, a login's by its site.
    const owner = /^scans\/([0-9a-f-]{36})\//i.exec(key)?.[1];
    const login = /^logins\/([0-9a-f-]{36})\//i.exec(key)?.[1];
    const [loginRow] = login ? await db.select({ projectId: schema.siteLogins.projectId }).from(schema.siteLogins).where(eq(schema.siteLogins.id, login)) : [];
    const mine = owner ? !!(await orgScan(ctx, req, owner)) : loginRow ? !!(await orgProject(ctx, req, loginRow.projectId)) : false;
    if (!mine) return reply.code(404).send({ error: 'not found' });
    let obj;
    try {
      obj = await storage.get(key);
    } catch (e) {
      console.error(`  [artifacts] storage unavailable for ${key}: ${(e as Error).message}`);
      return reply.code(503).send({ error: `storage unavailable: ${(e as Error).message}` });
    }
    if (!obj) return reply.code(404).send({ error: 'not found' });
    return reply.type(obj.contentType).header('cache-control', 'private, max-age=86400').send(obj.body);
  });

  registerAuthRoutes(app, ctx, alerts);
  registerExportRoutes(app, ctx);
  registerKeyRoutes(app, ctx);
  registerTeamRoutes(app, ctx, alerts);
  registerMcpRoutes(app, ctx);
  registerMissedRoutes(app, ctx);
  registerLessonRoutes(app, ctx);
  registerShareRoutes(app, ctx);
  registerMonitorRoutes(app, ctx, alerts);
  registerPreviewRoutes(app, ctx);
  registerLoginRoutes(app, ctx);
  registerAccessRoutes(app, ctx);
  registerAppBriefRoutes(app, ctx);
  registerTrackerRoutes(app, ctx);
  registerTicketTriggerRoutes(app, ctx);
  registerFlowRoutes(app, ctx);

  return {
    app,
    routes,
    close: async () => {
      await (await pdfBrowser.take())?.close();
      await app.close();
    },
  };
}

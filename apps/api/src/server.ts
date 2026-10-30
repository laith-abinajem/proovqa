// Local API + dashboard. Run: pnpm dev  (or pnpm --filter @proov/api start).
//   GET  /                                  dashboard (apps/web build)
//   POST /api/scans {target,maxPages,...}   queue a scan -> {scanId}
//   GET  /api/scans                          recent scans (with live progress)
//   GET  /api/scans/:id                      scan detail: verdict, scores, checklist, findings, pages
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

import { resolveTxt } from 'node:dns/promises';
import { MailpitInbox, vaultKeyFrom } from '@proov/auth-kit';
import { inboxUrl, loadConfig } from '@proov/config';
import { createDb, schema } from '@proov/db';
import { grade, overallScore } from '@proov/core';
import { createNotifier } from '@proov/notify';
import { buildReportData, cleanupScan, isVerified, listLogins, queueScan, recomputeVerdict, startMonitorScheduler, startWorker, trackerFor, withArabicForms, type ScanOptions } from '@proov/pipeline';
import { renderReportHtml, type ReportLang, type ReportMode } from '@proov/report';
import { createStorage } from '@proov/storage';
import { generateToken } from '@proov/verify';
import { and, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import Fastify from 'fastify';
import { chromium, type Browser } from 'playwright';
import { artifactPath as art, cleanTarget, hideSecurityFor, isUuid, type ApiContext } from './context.js';
import fastifyStatic from '@fastify/static';
import { appIndexHtml, BOT_HTML, WEB_DIST } from './dashboard.js';
import { registerAccessRoutes } from './routes/access.js';
import { registerExportRoutes } from './routes/exports.js';
import { registerFlowRoutes } from './routes/flows.js';
import { registerLoginRoutes } from './routes/logins.js';
import { registerMonitorRoutes } from './routes/monitors.js';
import { registerPreviewRoutes } from './routes/preview.js';
import { registerShareRoutes } from './routes/share.js';
import { registerTrackerRoutes } from './routes/trackers.js';

const cfg = loadConfig();
const db = createDb(cfg.DATABASE_URL);
const storage = createStorage({
  driver: cfg.STORAGE_DRIVER,
  fsRoot: cfg.STORAGE_FS_ROOT,
  s3: { endpoint: cfg.S3_ENDPOINT, accessKey: cfg.S3_ACCESS_KEY, secretKey: cfg.S3_SECRET_KEY, bucket: cfg.S3_BUCKET },
});
const app = Fastify({ logger: false, bodyLimit: 1_000_000 });
const port = cfg.API_PORT;
const vaultKey = vaultKeyFrom(cfg.VAULT_KEY);
const mailUrl = inboxUrl(cfg);
const inbox = mailUrl ? { inbox: new MailpitInbox(mailUrl), domain: cfg.INBOX_DOMAIN } : undefined;
const ctx: ApiContext = { cfg, db, storage, vaultKey, ...(inbox ? { inbox } : {}) };
const alerts = createNotifier({ smtpHost: cfg.SMTP_HOST, smtpPort: cfg.SMTP_PORT, from: cfg.SMTP_FROM });

const runOpts = {
  db,
  storage,
  trustTargets: cfg.LOCAL_DEV_TRUST_TARGETS,
  userAgent: cfg.SCANNER_USER_AGENT,
  defaults: { maxPages: cfg.SCAN_MAX_PAGES, maxFullPages: cfg.SCAN_MAX_FULL_PAGES },
  pageConcurrency: cfg.SCAN_PAGE_CONCURRENCY,
  vaultKey,
  ...(inbox ? { inbox } : {}),
};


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

// The dashboard (apps/web): index.html at "/", hashed bundles under /assets/ (cached for a year).
app.get('/', async (_req, reply) => reply.type('text/html').header('cache-control', 'no-cache').send(appIndexHtml()));
void app.register(fastifyStatic, { root: `${WEB_DIST}/assets`, prefix: '/assets/', maxAge: '365d', immutable: true });
app.get('/bot', async (_req, reply) => reply.type('text/html').send(BOT_HTML));
app.get('/api/health', async () => {
  const storageError = await storage.check().then(
    () => null,
    (e: unknown) => (e as Error).message,
  );
  return { ok: !storageError, trust: cfg.LOCAL_DEV_TRUST_TARGETS, ai: !!cfg.ANTHROPIC_API_KEY, storage: storageError ? `down: ${storageError}` : 'ok' };
});

// ---- scans ---------------------------------------------------------------------------------
app.post('/api/scans', async (req, reply) => {
  const b = (req.body ?? {}) as { target?: string; maxPages?: number; maxFullPages?: number; envType?: string; browser?: boolean; lightBrowser?: boolean; logins?: boolean; roles?: unknown; engines?: unknown; forms?: boolean; submitForms?: boolean; concurrency?: { sessions?: unknown }; writeTogether?: boolean; rateLimits?: boolean };
  const t = cleanTarget(b.target);
  if ('error' in t) return reply.code(400).send(t);
  const target = t.target;
  const options: ScanOptions = {};
  if (b.maxPages) options.maxPages = Math.min(Math.max(1, Number(b.maxPages)), 500);
  if (b.maxFullPages) options.maxFullPages = Math.min(Math.max(0, Number(b.maxFullPages)), 50);
  if (b.envType === 'test') options.envType = 'test';
  if (b.browser === false) options.browser = false;
  if (b.lightBrowser === false) options.lightBrowser = false;
  if (b.logins === false) options.logins = false;
  if (Array.isArray(b.roles)) options.roles = b.roles.filter((r): r is string => typeof r === 'string').slice(0, 20);
  if (b.forms === false) options.forms = false;
  if (b.submitForms === true) options.submitForms = true;
  if (b.writeTogether === true) options.writeTogether = true;
  if (b.rateLimits === true) options.rateLimits = true;
  if (typeof b.concurrency?.sessions === 'number' && Number.isFinite(b.concurrency.sessions)) options.concurrency = { sessions: Math.max(2, Math.min(25, Math.round(b.concurrency.sessions))) };
  if (Array.isArray(b.engines)) options.engines = [...new Set(b.engines.filter((e): e is 'webkit' | 'firefox' => e === 'webkit' || e === 'firefox'))];
  const scanId = await queueScan(db, target, options);
  return { scanId };
});

app.get('/api/scans', async () => {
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
  const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, id));
  if (!scan) return reply.code(404).send({ error: 'not found' });
  if (scan.status !== 'done') return { scan, findings: [], pages: [] };
  const data = await buildReportData(db, id, { assetSrc: art, hideSecurity: await hideSecurityFor(ctx, scan) });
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
  return { scan: { ...scan, coverage: withArabicForms(scan.coverage) }, findings: data?.findings ?? [], pages: data?.pages ?? [], fixed: data?.fixed ?? [], securityHidden: data?.securityHidden ?? 0, todos: data?.todos ?? [], history, tracker };
});

async function reportHtml(id: string, lang: ReportLang, mode: ReportMode, absolute: boolean, theme: 'dark' | 'light') {
  const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, id));
  if (!scan) return null;
  const data = await buildReportData(db, id, {
    assetSrc: (k) => (absolute ? `http://127.0.0.1:${port}${art(k)}` : art(k)),
    hideSecurity: await hideSecurityFor(ctx, scan),
  });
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
  const html = await reportHtml(id, lang, mode, false, theme);
  if (!html) return reply.code(404).send({ error: 'scan not found' });
  return reply.type('text/html').send(html);
});

let pdfBrowser: Browser | null = null;
app.get('/api/scans/:id/report.pdf', async (req, reply) => {
  const { id } = req.params as { id: string };
  if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
  const { lang, mode } = q(req);
  const html = await reportHtml(id, lang, mode, true, 'light');
  if (!html) return reply.code(404).send({ error: 'scan not found' });
  pdfBrowser ??= await chromium.launch({ headless: true });
  const ctx = await pdfBrowser.newContext();
  try {
    const page = await ctx.newPage();
    await page.setContent(html, { waitUntil: 'networkidle', timeout: 60_000 });
    const pdf = await page.pdf({ format: 'A4', printBackground: true, margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' } });
    return reply
      .type('application/pdf')
      .header('content-disposition', `inline; filename="proov-${mode}-${lang}-${id.slice(0, 8)}.pdf"`)
      .send(Buffer.from(pdf));
  } finally {
    await ctx.close();
  }
});

// ---- review actions ---------------------------------------------------------------------------
// Delete the test records this scan's forms created (only marked records with their own
// address; see packages/pipeline/src/cleanup.ts).
app.post('/api/scans/:id/cleanup', async (req, reply) => {
  const { id } = req.params as { id: string };
  if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
  try {
    return await cleanupScan(id, { db, vaultKey, trustTargets: cfg.LOCAL_DEV_TRUST_TARGETS, ...(inbox ? { inbox } : {}) });
  } catch (e) {
    return reply.code(400).send({ error: (e as Error).message });
  }
});

app.patch('/api/findings/:id', async (req, reply) => {
  const { id } = req.params as { id: string };
  if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
  const b = (req.body ?? {}) as { customerStatus?: string };
  const allowed = ['open', 'disputed', 'accepted-risk', 'wont-fix'] as const;
  const status = allowed.find((s) => s === b.customerStatus);
  if (!status) return reply.code(400).send({ error: `customerStatus must be one of ${allowed.join(', ')}` });
  const [f] = await db.update(schema.findings).set({ customerStatus: status }).where(eq(schema.findings.id, id)).returning();
  if (!f) return reply.code(404).send({ error: 'not found' });
  if (f.ruleId) {
    if (status === 'disputed') await db.update(schema.issuePatterns).set({ rejected: sql`${schema.issuePatterns.rejected} + 1` }).where(eq(schema.issuePatterns.ruleId, f.ruleId));
    if (status === 'accepted-risk' || status === 'wont-fix') {
      await db.update(schema.issuePatterns).set({ approved: sql`${schema.issuePatterns.approved} + 1` }).where(eq(schema.issuePatterns.ruleId, f.ruleId));
    }
  }
  await db.insert(schema.auditLog).values({ actorType: 'user', actorId: 'local', action: 'finding.status', target: id, meta: { status } });
  await recomputeVerdict(db, f.scanId);
  const [scan] = await db.select({ verdict: schema.scans.verdict, reasons: schema.scans.verdictReasons }).from(schema.scans).where(eq(schema.scans.id, f.scanId));
  return { ok: true, verdict: scan?.verdict, reasons: scan?.reasons };
});

// ---- projects & verification -------------------------------------------------------------------
app.get('/api/projects', async () => {
  const projects = await db.select().from(schema.projects).orderBy(desc(schema.projects.createdAt));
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
  const [last] = await db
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
  const r = await verificationRow(id);
  if (!r) return reply.code(400).send({ error: 'only websites can be verified' });
  const origin = r.project.origin!;
  let ok = false;
  let detail = '';
  try {
    if (method === 'meta') {
      const res = await fetch(origin + '/', { redirect: 'follow', signal: AbortSignal.timeout(15_000), headers: { 'user-agent': cfg.SCANNER_USER_AGENT } });
      const head = ((await res.text()).split(/<\/head>/i)[0] ?? '').slice(0, 300_000);
      ok = new RegExp(`<meta[^>]+name=["']proov-verification["'][^>]+content=["']${r.v.token}["']`, 'i').test(head);
      detail = ok ? 'meta tag found in <head>' : 'meta tag not found in the root page <head>';
    } else if (method === 'file') {
      const res = await fetch(origin + '/.well-known/proov-verification.txt', { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
      ok = res.status === 200 && (await res.text()).includes(r.v.token);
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
  await db.insert(schema.auditLog).values({ actorType: 'user', actorId: 'local', action: 'domain.verify', target: id, meta: { method, ok } });
  return { ok, detail };
});

// Console + network evidence of one tested page (fetched on demand: it can be large).
app.get('/api/page-results/:id/evidence', async (req, reply) => {
  const { id } = req.params as { id: string };
  if (!isUuid(id)) return reply.code(400).send({ error: 'bad id' });
  const [row] = await db.select({ evidence: schema.pageResults.evidence, scanId: schema.pageResults.scanId }).from(schema.pageResults).where(eq(schema.pageResults.id, id));
  if (!row) return reply.code(404).send({ error: 'not found' });
  return row.evidence ?? { console: [], network: [] };
});

// Open issues across every site: the findings of each site's latest finished scan.
app.get('/api/issues', async () => {
  const latest = await db.execute(sql`
    SELECT DISTINCT ON (s.project_id) s.id, s.project_id, s.target, s.finished_at
    FROM scans s WHERE s.status = 'done'
    ORDER BY s.project_id, s.finished_at DESC NULLS LAST
  `);
  const rows = latest as unknown as { id: string; project_id: string; target: string; finished_at: string }[];
  const out = [];
  for (const r of rows) {
    const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, r.id));
    if (!scan) continue;
    const data = await buildReportData(db, r.id, { assetSrc: art, hideSecurity: await hideSecurityFor(ctx, scan) });
    for (const f of data?.findings ?? []) out.push({ ...f, scanId: r.id, site: r.target, scannedAt: r.finished_at });
  }
  return out;
});

app.get('/api/patterns', async () => db.select().from(schema.issuePatterns).orderBy(desc(schema.issuePatterns.sitesSeen), desc(schema.issuePatterns.occurrences)).limit(50));

// ---- artifacts --------------------------------------------------------------------------------
app.get('/artifacts/*', async (req, reply) => {
  const key = (req.params as { '*': string })['*'];
  // Only the keys Proov writes: page and finding screenshots, and the after-login screenshot.
  const allowed =
    /^scans\/[0-9a-f-]{36}\/(pages|findings|forms)\/[\w.-]+\.jpg$/i.test(key) || /^scans\/[0-9a-f-]{36}\/evidence\/\d+(\.webm|-trace\.zip)$/i.test(key) || /^logins\/[0-9a-f-]{36}\/landing\.jpg$/i.test(key);
  if (!allowed) return reply.code(400).send({ error: 'bad key' });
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

registerExportRoutes(app, ctx);
registerShareRoutes(app, ctx);
registerMonitorRoutes(app, ctx, alerts);
registerPreviewRoutes(app, ctx);
registerLoginRoutes(app, ctx);
registerAccessRoutes(app, ctx);
registerTrackerRoutes(app, ctx);
registerFlowRoutes(app, ctx);

// ---- start ------------------------------------------------------------------------------------
const worker = cfg.EMBEDDED_WORKER ? startWorker({ ...runOpts, concurrency: cfg.WORKER_CONCURRENCY, log: (m) => console.log(m) }) : null;
const monitors = cfg.EMBEDDED_WORKER ? startMonitorScheduler({ db, storage, alerts, publicBaseUrl: cfg.PUBLIC_BASE_URL, log: (m) => console.log(m) }) : null;

app.listen({ port, host: '0.0.0.0' }).then(() => {
  console.log(`\n  Proov dashboard → http://localhost:${port}`);
  console.log(
    `  worker: ${worker ? `embedded (${cfg.WORKER_CONCURRENCY} scans × ${cfg.SCAN_PAGE_CONCURRENCY} pages at a time)` : 'external (run pnpm worker)'} · storage: ${cfg.STORAGE_DRIVER} · dev trust: ${cfg.LOCAL_DEV_TRUST_TARGETS}\n`,
  );
});

const shutdown = async () => {
  monitors?.stop();
  await worker?.stop();
  await pdfBrowser?.close();
  await app.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

// Local API + dashboard. Run: pnpm --filter @proov/api start  (needs the Docker stack up).
//   GET  /                        -> dashboard
//   POST /api/scans {target}      -> run a scan, return verdict + findings
//   GET  /api/scans               -> recent scans
//   GET  /api/scans/:id           -> one scan + findings
//   GET  /api/scans/:id/report    -> bilingual HTML report (?lang=en|ar)

import { loadConfig } from '@proov/config';
import type { Severity, Verdict } from '@proov/core';
import { createDb, schema } from '@proov/db';
import { runScan } from '@proov/pipeline';
import { renderReportHtml, type ReportData } from '@proov/report';
import { desc, eq } from 'drizzle-orm';
import Fastify from 'fastify';
import { DASHBOARD_HTML } from './dashboard.js';

const cfg = loadConfig();
const db = createDb(cfg.DATABASE_URL);
const app = Fastify({ logger: false });

app.get('/', async (_req, reply) => reply.type('text/html').send(DASHBOARD_HTML));

app.post('/api/scans', async (req, reply) => {
  const body = req.body as { target?: string };
  if (!body?.target) return reply.code(400).send({ error: 'target is required' });
  try {
    const out = await runScan({ target: body.target, databaseUrl: cfg.DATABASE_URL });
    return {
      scanId: out.scanId,
      verdict: out.verdict.verdict,
      findingCount: out.findingCount,
      findings: await findingsFor(out.scanId),
    };
  } catch (e) {
    return reply.code(500).send({ error: (e as Error).message });
  }
});

app.get('/api/scans', async () => {
  const rows = await db
    .select({ id: schema.scans.id, verdict: schema.scans.verdict, projectId: schema.scans.projectId, createdAt: schema.scans.createdAt })
    .from(schema.scans)
    .orderBy(desc(schema.scans.createdAt))
    .limit(25);
  const out = [];
  for (const r of rows) {
    const [proj] = await db.select({ name: schema.projects.name }).from(schema.projects).where(eq(schema.projects.id, r.projectId));
    out.push({ id: r.id, verdict: r.verdict, target: proj?.name ?? '' });
  }
  return out;
});

app.get('/api/scans/:id', async (req) => {
  const { id } = req.params as { id: string };
  const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, id));
  return { scan, findings: await findingsFor(id) };
});

app.get('/api/scans/:id/report', async (req, reply) => {
  const { id } = req.params as { id: string };
  const lang = ((req.query as { lang?: string }).lang === 'ar' ? 'ar' : 'en') as 'en' | 'ar';
  const data = await reportDataFor(id);
  if (!data) return reply.code(404).send({ error: 'scan not found' });
  return reply.type('text/html').send(renderReportHtml(data, lang));
});

async function findingsFor(scanId: string) {
  return db
    .select({
      severity: schema.findings.severity,
      title: schema.findings.title,
      url: schema.findings.url,
      oracle: schema.findings.oracle,
      category: schema.findings.category,
      fixHint: schema.findings.fixHint,
    })
    .from(schema.findings)
    .where(eq(schema.findings.scanId, scanId));
}

async function reportDataFor(scanId: string): Promise<ReportData | null> {
  const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  if (!scan) return null;
  const [proj] = await db.select().from(schema.projects).where(eq(schema.projects.id, scan.projectId));
  const findings = await findingsFor(scanId);
  return {
    target: proj?.name ?? scanId,
    scanDate: (scan.createdAt ?? new Date()).toISOString().slice(0, 10),
    verdict: (scan.verdict ?? 'ready-with-risks') as Verdict,
    verdictReasons: (scan.verdictReasons as string[] | null) ?? [],
    findings: findings.map((f) => ({ ...f, severity: f.severity as Severity })),
    coverage: { pagesTested: 1, pagesTotal: 1, notCovered: [] },
  };
}

const port = 3001;
app.listen({ port, host: '0.0.0.0' }).then(() => {
  console.log(`\n  Proov dashboard → http://localhost:${port}\n`);
});

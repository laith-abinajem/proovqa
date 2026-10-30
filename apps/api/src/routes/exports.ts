// Exports: JSON, JUnit (CI), fix prompts for coding agents, Markdown issues, evidence zip.
//   GET /api/scans/:id/export.json
//   GET /api/scans/:id/findings.csv       (spreadsheets; formula-safe cells)
//   GET /api/scans/:id/junit.xml
//   GET /api/scans/:id/fix-prompts.md
//   GET /api/scans/:id/evidence.zip
//   GET /api/scans/:id/playwright.zip     (a Playwright test project for the site's repo)
//   GET /api/findings/:id/fix-prompt      (text — paste into Cursor / Claude Code / Copilot)
//   GET /api/findings/:id/issue.md        (Markdown — paste into GitHub / Jira / Linear)

import { schema } from '@proov/db';
import { evidenceZip, exportCsv, exportJson, exportJunit, fixPrompt, fixPromptBundle, listFlows, markdownIssue, playwrightProjectZip } from '@proov/pipeline';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { embeddedAssetSrc, isUuid, reportDataFor, scanById, type ApiContext } from '../context.js';

const download = (reply: FastifyReply, type: string, name: string, body: string | Buffer) =>
  reply.type(type).header('content-disposition', `attachment; filename="${name}"`).send(body);

export function registerExportRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const finished = async (id: string, reply: FastifyReply) => {
    if (!isUuid(id)) {
      await reply.code(400).send({ error: 'bad id' });
      return null;
    }
    const scan = await scanById(ctx, id);
    if (!scan) {
      await reply.code(404).send({ error: 'scan not found' });
      return null;
    }
    if (scan.status !== 'done') {
      await reply.code(409).send({ error: `scan is ${scan.status}` });
      return null;
    }
    return scan;
  };

  app.get('/api/scans/:id/export.json', async (req, reply) => {
    const { id } = req.params as { id: string };
    const scan = await finished(id, reply);
    if (!scan) return reply;
    const data = await reportDataFor(ctx, scan);
    return download(reply, 'application/json', `proov-${id.slice(0, 8)}.json`, exportJson(data!, id));
  });

  app.get('/api/scans/:id/findings.csv', async (req, reply) => {
    const { id } = req.params as { id: string };
    const scan = await finished(id, reply);
    if (!scan) return reply;
    const data = await reportDataFor(ctx, scan);
    return download(reply, 'text/csv; charset=utf-8', `proov-${id.slice(0, 8)}-findings.csv`, exportCsv(data!));
  });

  app.get('/api/scans/:id/junit.xml', async (req, reply) => {
    const { id } = req.params as { id: string };
    const scan = await finished(id, reply);
    if (!scan) return reply;
    const data = await reportDataFor(ctx, scan);
    return download(reply, 'application/xml', `proov-${id.slice(0, 8)}-junit.xml`, exportJunit(data!));
  });

  app.get('/api/scans/:id/fix-prompts.md', async (req, reply) => {
    const { id } = req.params as { id: string };
    const scan = await finished(id, reply);
    if (!scan) return reply;
    const data = await reportDataFor(ctx, scan);
    return download(reply, 'text/markdown; charset=utf-8', `proov-${id.slice(0, 8)}-fix-prompts.md`, fixPromptBundle(data!));
  });

  app.get('/api/scans/:id/evidence.zip', async (req, reply) => {
    const { id } = req.params as { id: string };
    const scan = await finished(id, reply);
    if (!scan) return reply;
    const data = await reportDataFor(ctx, scan);
    const embedded = await reportDataFor(ctx, scan, { assetSrc: embeddedAssetSrc(ctx) });
    const zip = await evidenceZip(data!, id, (key) => ctx.storage.get(key), embedded!);
    return download(reply, 'application/zip', `proov-${id.slice(0, 8)}-evidence.zip`, Buffer.from(zip));
  });

  app.get('/api/scans/:id/playwright.zip', async (req, reply) => {
    const { id } = req.params as { id: string };
    const scan = await finished(id, reply);
    if (!scan) return reply;
    const data = await reportDataFor(ctx, scan);
    const flows = await listFlows(ctx.db, scan.projectId);
    return download(reply, 'application/zip', `proov-tests-${id.slice(0, 8)}.zip`, Buffer.from(playwrightProjectZip(data!, id, scan.target ?? '', flows)));
  });

  const findingWithScan = async (id: string, reply: FastifyReply) => {
    if (!isUuid(id)) {
      await reply.code(400).send({ error: 'bad id' });
      return null;
    }
    const [row] = await ctx.db.select({ scanId: schema.findings.scanId }).from(schema.findings).where(eq(schema.findings.id, id));
    const scan = row ? await scanById(ctx, row.scanId) : null;
    const data = scan ? await reportDataFor(ctx, scan) : null;
    const f = data?.findings.find((x) => x.id === id);
    if (!data || !f) {
      await reply.code(404).send({ error: 'finding not found' });
      return null;
    }
    return { data, f };
  };

  app.get('/api/findings/:id/fix-prompt', async (req, reply) => {
    const r = await findingWithScan((req.params as { id: string }).id, reply);
    if (!r) return reply;
    return reply.type('text/plain; charset=utf-8').send(fixPrompt(r.f, r.data.target));
  });

  app.get('/api/findings/:id/issue.md', async (req, reply) => {
    const r = await findingWithScan((req.params as { id: string }).id, reply);
    if (!r) return reply;
    return reply.type('text/markdown; charset=utf-8').send(markdownIssue(r.f, r.data.target));
  });
}

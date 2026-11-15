// Build ReportData from the database (shared by the API and the CLI), and recompute the
// verdict after review actions (accepted risk / won't fix / dispute).

import { computeVerdict, type ChecklistItem, type Severity, type Verdict } from '@proov/core';
import { schema, type Db } from '@proov/db';
import { arabicCaseDetail, arabicCaseName, arabicDetail, arabicTitle, type ReportChange, type ReportData, type ReportJourneys, type ReportFinding, type ReportPage } from '@proov/report';
import type { ChangeCheckResult } from './change.js';
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import { doubtFor } from './doubts.js';
import { fixHintArFor } from './fix-hints.js';
import { inferKinds, loadLibrary, recommendedChecks } from './experience-round.js';
import { customerTodos } from './todos.js';
import type { AppBrief } from './understand.js';

export interface BuildOptions {
  /** Turn an object-store key into an image src (API URL or data URI). */
  assetSrc: (key: string) => string | Promise<string>;
  /** Hide security/compromise details (unverified domain in production). */
  hideSecurity?: boolean;
  /** Lessons from other scans worth checking (default true): only a rendered report shows them, so a caller that only
   *  reads the findings leaves them out and does not load the library. */
  recommended?: boolean;
}

const SEV: Record<string, number> = { S1: 0, S2: 1, S3: 2, S4: 3 };

/** The detail under a finding's title: `actual` is "title\ndetail" (findings.ts), with the title
 *  before " (N pages)" was added for a grouped finding. */
export function detailOf(title: string, actual: string): string {
  const base = title.replace(/ \(\d+ pages\)$/, '');
  return actual.startsWith(`${base}\n`) ? actual.slice(base.length + 1) : actual === base ? '' : actual;
}

export async function buildReportData(db: Db, scanId: string, opts: BuildOptions): Promise<ReportData | null> {
  const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  if (!scan) return null;
  const [project] = await db.select().from(schema.projects).where(eq(schema.projects.id, scan.projectId));

  const rows = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
  const ids = rows.map((r) => r.id);
  const ev = ids.length ? await db.select().from(schema.evidence).where(inArray(schema.evidence.findingId, ids)) : [];
  const shotOf = new Map<string, string>();
  for (const e of ev) if (e.type === 'screenshot') shotOf.set(e.findingId, e.objectKey);
  for (const e of ev) if (e.type === 'page-screenshot' && !shotOf.has(e.findingId)) shotOf.set(e.findingId, e.objectKey);
  const videoOf = new Map(ev.filter((e) => e.type === 'video').map((e) => [e.findingId, e.objectKey]));
  const traceOf = new Map(ev.filter((e) => e.type === 'trace').map((e) => [e.findingId, e.objectKey]));

  // Lifecycle across this site's scans: when each issue was first seen and in how many scans.
  const fps = [...new Set(rows.map((r) => r.fingerprint))];
  const life = new Map<string, { firstSeen: string; scans: number }>();
  if (fps.length) {
    const hist = await db
      .select({ fp: schema.findings.fingerprint, first: sql<string>`min(${schema.scans.createdAt})`, n: sql<number>`count(distinct ${schema.scans.id})::int` })
      .from(schema.findings)
      .innerJoin(schema.scans, eq(schema.scans.id, schema.findings.scanId))
      .where(and(eq(schema.scans.projectId, scan.projectId), inArray(schema.findings.fingerprint, fps), lte(schema.scans.createdAt, scan.createdAt)))
      .groupBy(schema.findings.fingerprint);
    for (const h of hist) life.set(h.fp, { firstSeen: new Date(h.first).toISOString(), scans: h.n });
  }

  // Issues already opened for these problems (any earlier scan) — in the tracker connected now,
  // when there is one, so a repository the site has moved away from is not shown.
  const sent = new Map<string, { tracker: string; key: string; url: string }>();
  if (fps.length) {
    const [current] = await db.select({ label: schema.issueTrackers.label }).from(schema.issueTrackers).where(eq(schema.issueTrackers.projectId, scan.projectId));
    const rowsSent = await db
      .select()
      .from(schema.sentIssues)
      .where(and(eq(schema.sentIssues.projectId, scan.projectId), inArray(schema.sentIssues.fingerprint, fps), ...(current ? [eq(schema.sentIssues.target, current.label)] : [])));
    for (const s of rowsSent) sent.set(s.fingerprint, { tracker: s.tracker, key: s.key, url: s.url });
  }

  let hidden = 0;
  const findings: ReportFinding[] = [];
  for (const r of rows.sort((a, b) => (SEV[a.severity] ?? 9) - (SEV[b.severity] ?? 9) || b.affectedPages - a.affectedPages)) {
    if (opts.hideSecurity && (r.category === 'security' || r.category === 'compromise')) {
      hidden++;
      continue;
    }
    const key = shotOf.get(r.id);
    const titleAr = arabicTitle(r.ruleId ?? undefined, r.title);
    const detail = detailOf(r.title, r.actual);
    const detailAr = detail ? arabicDetail(r.ruleId ?? undefined, detail) : null;
    const fixHintAr = fixHintArFor(r.ruleId ?? undefined);
    findings.push({
      id: r.id,
      ruleId: r.ruleId ?? undefined,
      severity: r.severity as Severity,
      title: r.title,
      url: r.url,
      oracle: r.oracle,
      category: r.category,
      fixHint: r.fixHint,
      type: r.type as ReportFinding['type'],
      affectedPages: r.affectedPages,
      historyStatus: r.historyStatus,
      customerStatus: r.customerStatus,
      shotSrc: key ? await opts.assetSrc(key) : null,
      ...(titleAr ? { titleAr } : {}),
      ...(detailAr ? { detailAr } : {}),
      ...(fixHintAr ? { fixHintAr } : {}),
      ...(videoOf.get(r.id) ? { videoSrc: await opts.assetSrc(videoOf.get(r.id)!) } : {}),
      ...(traceOf.get(r.id) ? { traceSrc: await opts.assetSrc(traceOf.get(r.id)!) } : {}),
      steps: r.steps as string[],
      actual: r.actual,
      whyNotBug: doubtFor(r.ruleId ?? '', r.type, r.reviewReason),
      ...(sent.get(r.fingerprint) ? { issue: sent.get(r.fingerprint)! } : {}),
      reproductions: r.reproductions,
      deterministic: r.deterministic,
      expected: r.expected,
      ...(life.get(r.fingerprint) ? { firstSeen: life.get(r.fingerprint)!.firstSeen, seenInScans: life.get(r.fingerprint)!.scans } : {}),
    } as ReportFinding);
  }

  const results = await db
    .select({
      r: schema.pageResults,
      url: schema.pages.url,
      title: schema.pages.title,
    })
    .from(schema.pageResults)
    .innerJoin(schema.pages, eq(schema.pages.id, schema.pageResults.pageId))
    .where(eq(schema.pageResults.scanId, scanId))
    .orderBy(asc(schema.pageResults.createdAt));
  const findingsPerPage = new Map<string, number>();
  for (const r of rows) if (r.pageId) findingsPerPage.set(r.pageId, (findingsPerPage.get(r.pageId) ?? 0) + 1);
  const pages: ReportPage[] = [];
  for (const x of results) {
    const shots = [];
    for (const s of x.r.screenshots ?? []) shots.push({ viewport: s.viewport, src: await opts.assetSrc(s.key) });
    pages.push({
      id: x.r.id,
      hasEvidence: !!x.r.evidence,
      url: x.url ?? '',
      title: x.title,
      status: x.r.status,
      depth: x.r.depth,
      httpStatus: x.r.httpStatus,
      findings: findingsPerPage.get(x.r.pageId) ?? 0,
      shots,
      metrics: x.r.metrics,
      notTestedReason: x.r.notTestedReason,
      checkErrors: x.r.checkErrors,
      screens: x.r.screens ?? null,
      ...(x.r.role ? { role: x.r.role } : {}),
      ...(x.r.visual
        ? {
            visual: {
              previousScanId: x.r.visual.previousScanId,
              shots: await Promise.all(
                x.r.visual.shots.map(async (v) => ({
                  viewport: v.viewport,
                  changedPercent: v.changedPercent,
                  before: await opts.assetSrc(v.previousKey),
                  ...(v.diffKey ? { diff: await opts.assetSrc(v.diffKey) } : {}),
                })),
              ),
              ...(x.r.visual.engines?.length
                ? {
                    engines: await Promise.all(
                      x.r.visual.engines.map(async (e) => ({ engine: e.engine, viewport: e.viewport, differentPercent: e.differentPercent, ...(e.diffKey ? { diff: await opts.assetSrc(e.diffKey) } : {}) })),
                    ),
                  }
                : {}),
            },
          }
        : {}),
    });
  }

  const cov = (scan.coverage ?? {}) as Record<string, unknown>;
  const profile = (scan.profile ?? null) as ReportData['profile'];
  // The kinds the app was understood to be (its owner's words win); the platform's guess only without a brief.
  const brief = cov['appBrief'] as AppBrief | undefined;
  const kinds = brief?.kinds.length ? brief.kinds : inferKinds((scan.profile as { platform?: string | null } | null) ?? null);
  const recommended = opts.recommended === false ? [] : recommendedChecks(await loadLibrary(db), kinds);
  const change = await changeOf(cov['change'], opts.assetSrc);
  const journeys = await journeysOf(cov['journeys'], opts.assetSrc);

  return {
    target: project?.name ?? scan.target ?? scanId,
    scanDate: (scan.finishedAt ?? scan.createdAt).toISOString().slice(0, 16).replace('T', ' '),
    verdict: (scan.verdict ?? 'ready-with-risks') as Verdict,
    verdictReasons: scan.verdictReasons ?? [],
    findings,
    coverage: {
      pagesTested: Number(cov['pagesTested'] ?? pages.length),
      pagesTotal: Number(cov['pagesDiscovered'] ?? pages.length),
      pagesFull: Number(cov['pagesFull'] ?? 0),
      elementsTested: Number(cov['elementsTested'] ?? 0),
      elementsTotal: Number(cov['elementsTotal'] ?? 0),
      notCovered: (cov['notCovered'] as string[] | undefined) ?? [],
      ...(cov['checksRun'] ? { checksRun: cov['checksRun'] as ReportData['coverage']['checksRun'] } : {}),
    },
    scores: (scan.scores ?? undefined) as Record<string, number | null> | undefined,
    checklist: (scan.checklist ?? undefined) as ReportData['checklist'],
    pages,
    fixed: (cov['fixed'] as { title: string }[] | undefined) ?? [],
    profile,
    todos: customerTodos({
      checklist: (scan.checklist ?? []) as { key: string; state: string }[],
      coverage: cov,
      profile: scan.profile as Parameters<typeof customerTodos>[0]['profile'],
      isFile: !/^https?:/i.test(scan.target ?? ''),
    }),
    ...(hidden ? { securityHidden: hidden } : {}),
    ...(recommended.length ? { recommendedChecks: recommended } : {}),
    ...(change ? { change } : {}),
    ...(journeys ? { journeys } : {}),
  } as ReportData;
}

type StoredChange = Omit<ReportChange, 'files' | 'results'> & { files?: string[]; results?: ChangeCheckResult[] };

/** The change a scan tested, as stored in its coverage, with each check's picture as a link. */
async function changeOf(stored: unknown, assetSrc: (key: string) => Promise<string> | string): Promise<ReportChange | null> {
  if (!stored || typeof stored !== 'object') return null;
  const c = stored as StoredChange;
  return {
    ...(c.summary ? { summary: c.summary } : {}),
    ...(c.ticket ? { ticket: c.ticket } : {}),
    ...(c.title ? { title: c.title } : {}),
    ...(c.branch ? { branch: c.branch } : {}),
    ...(c.commit ? { commit: c.commit } : {}),
    files: c.files?.length ?? 0,
    pages: c.pages ?? [],
    notes: c.notes ?? [],
    results: await checksOf(c.results ?? [], assetSrc),
  };
}

/** The main journeys a scan walked, as stored in its coverage. */
async function journeysOf(stored: unknown, assetSrc: (key: string) => Promise<string> | string): Promise<ReportJourneys | null> {
  if (!stored || typeof stored !== 'object') return null;
  const j = stored as { results?: ChangeCheckResult[]; notes?: string[] };
  return { results: await checksOf(j.results ?? [], assetSrc), notes: j.notes ?? [] };
}

const checksOf = (results: ChangeCheckResult[], assetSrc: (key: string) => Promise<string> | string) =>
  Promise.all(
    results.map(async (r) => ({
      name: r.name,
      verify: r.verify,
      startUrl: r.startUrl,
      ...(r.role ? { role: r.role } : {}),
      outcome: r.outcome,
      steps: r.steps,
      ...(r.reason ? { reason: r.reason } : {}),
      ...(r.owner?.length ? { owner: r.owner } : {}),
      shotSrc: r.shotKey ? await assetSrc(r.shotKey) : null,
    })),
  );

/** A scan's coverage with Arabic beside each form case's name and result (the Forms tab), when
 *  there is one; everything else as stored. */
export function withArabicForms(coverage: unknown): unknown {
  const cov = coverage as { forms?: { reports?: { cases?: { name: string; detail: string }[] }[] } } | null;
  if (!cov?.forms?.reports) return coverage;
  return {
    ...cov,
    forms: {
      ...cov.forms,
      reports: cov.forms.reports.map((r) => ({
        ...r,
        cases: (r.cases ?? []).map((c) => {
          const nameAr = arabicCaseName(c.name);
          const detailAr = arabicCaseDetail(c.detail);
          return { ...c, ...(nameAr ? { nameAr } : {}), ...(detailAr ? { detailAr } : {}) };
        }),
      })),
    },
  };
}

/** Recompute the verdict from stored checklist + current findings (after review actions). */
export async function recomputeVerdict(db: Db, scanId: string): Promise<void> {
  const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  if (!scan || scan.status !== 'done') return;
  const rows = await db.select().from(schema.findings).where(eq(schema.findings.scanId, scanId));
  const v = computeVerdict(
    (scan.checklist ?? []) as ChecklistItem[],
    rows
      .filter((r) => r.type === 'bug' && r.customerStatus !== 'disputed')
      .map((r) => ({
        severity: r.severity as Severity,
        owner: r.owner,
        onCriticalFlow: r.onCriticalFlow,
        customerStatus: r.customerStatus,
      })),
  );
  await db.update(schema.scans).set({ verdict: v.verdict, verdictReasons: v.reasons }).where(eq(schema.scans.id, scanId));
}

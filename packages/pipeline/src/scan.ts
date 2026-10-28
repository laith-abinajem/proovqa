// The scan pipeline (HTML path — no browser yet). Proves Phase 0 end to end:
//   get HTML -> detectors -> findings (validated) -> verdict -> store in Postgres -> report.
// The browser path (axe/Lighthouse/responsive + the agent) plugs in here when Playwright is wired.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  computeVerdict,
  isPublishableAsBug,
  validateFinding,
  type ChecklistItem,
  type Finding,
  type VerdictResult,
} from '@proov/core';
import { createDb, schema } from '@proov/db';
import { runBrowserDetectors } from '@proov/browser';
import { runHtmlDetectors, type DetectorCandidate } from '@proov/detectors';
import { renderReportHtml, type ReportData } from '@proov/report';

export interface ScanInput {
  /** A URL to fetch, or a local file path (for the bug zoo). */
  target: string;
  databaseUrl: string;
  /** Run the real browser detectors (axe, responsive, console/network). Default true. */
  browser?: boolean;
}

export interface ScanOutput {
  scanId: string;
  verdict: VerdictResult;
  findingCount: number;
  reportEn: string;
  reportAr: string;
}

const FIX_HINTS: Record<string, string> = {
  'seo-title-missing': 'Add a unique <title> to the page <head>.',
  'seo-meta-description-missing': 'Add a <meta name="description"> summarising the page.',
  'rtl-dir-missing': 'Add dir="rtl" to <html> on Arabic pages.',
  'bidi-unisolated-run': 'Wrap Latin/number runs in <bdi> or dir="ltr".',
  'content-placeholder': 'Replace placeholder text with real content before launch.',
  'input-keyboard': 'Set inputmode="numeric" (or type="tel") on phone/number fields.',
  'input-no-label': 'Associate a <label> with the input.',
  'sec-hsts-missing': 'Send a Strict-Transport-Security header.',
  'sec-csp-missing': 'Add a Content-Security-Policy header.',
  'sec-nosniff-missing': 'Send X-Content-Type-Options: nosniff.',
};

async function getHtml(target: string): Promise<{ html: string; headers: Record<string, string> }> {
  if (/^https?:\/\//.test(target)) {
    const res = await fetch(target, { headers: { 'user-agent': 'ProovBot/0.1 (+https://proovqa.com/bot)' } });
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => (headers[k] = v));
    return { html: await res.text(), headers };
  }
  return { html: readFileSync(target, 'utf8'), headers: {} };
}

function detectLocale(html: string): string {
  const m = html.match(/<html[^>]*\blang=["']?([a-zA-Z-]+)/);
  return m?.[1]?.toLowerCase().split('-')[0] ?? 'en';
}

/** Map a detector candidate to a full, validated Finding. */
function toFinding(c: DetectorCandidate, url: string, locale: string, i: number): Finding | null {
  const type = c.deterministic && isPublishableAsBug(c.oracle) ? 'bug' : isPublishableAsBug(c.oracle) ? 'bug' : 'observation';
  const finding: Finding = {
    id: `f_${i}`,
    fingerprint: `${c.ruleId}:${c.locator}`,
    type,
    title: c.title,
    url,
    category: c.category,
    severity: c.severity,
    confidence: c.deterministic ? 'high' : 'medium',
    oracle: c.oracle,
    owner: 'site',
    onCriticalFlow: false,
    env: {
      browser: 'html-fetch',
      browserVersion: '0',
      viewport: 'n/a',
      locale,
      timezone: 'UTC',
      egressCountry: 'local',
      timestamp: new Date().toISOString(),
    },
    steps: [`Load ${url}`, `Inspect ${c.locator}`],
    expected: 'Conforms to the rule',
    actual: c.detail ? `${c.title} (${c.detail})` : c.title,
    reproductions: 1,
    evidence: [{ type: 'dom', ref: c.locator }],
    fixHint: FIX_HINTS[c.ruleId] ?? 'See the finding detail.',
    historyStatus: 'new',
    customerStatus: 'open',
    deterministic: c.deterministic,
  };
  return validateFinding(finding).length === 0 ? finding : null;
}

/** Derive a few checklist items from the findings so the verdict is meaningful. */
function checklistFrom(findings: Finding[]): ChecklistItem[] {
  const has = (rule: string) => findings.some((f) => f.fingerprint.startsWith(rule));
  return [
    { key: 'seo-basics', blocking: false, state: has('seo-title-missing') ? 'failed' : 'passed' },
    { key: 'content-clean', blocking: false, state: has('content-placeholder') ? 'failed' : 'passed' },
    { key: 'rtl-basics', blocking: false, state: has('rtl-dir-missing') ? 'failed' : 'passed' },
    { key: 'passive-security', blocking: false, state: has('sec-') ? 'failed' : 'passed' },
    { key: 'accessibility', blocking: false, state: has('a11y-') ? 'failed' : 'passed' },
    { key: 'responsive', blocking: false, state: has('responsive-') ? 'failed' : 'passed' },
  ];
}

export async function runScan(input: ScanInput): Promise<ScanOutput> {
  const db = createDb(input.databaseUrl);
  const { html, headers } = await getHtml(input.target);
  const locale = detectLocale(html);
  const url = /^https?:\/\//.test(input.target) ? input.target : `file://${input.target}`;

  // 1. detect — HTML/header detectors always; browser detectors (axe, responsive, console/net)
  //    when enabled (needs Chromium). file:// works for the bug zoo; http(s) for real sites.
  const candidates: DetectorCandidate[] = [...runHtmlDetectors(html, { url, locale, headers })];
  if (input.browser !== false) {
    const browserUrl = /^https?:\/\//.test(input.target) ? input.target : `file://${resolve(input.target)}`;
    try {
      const browserCandidates = await runBrowserDetectors(browserUrl, { locale });
      candidates.push(...browserCandidates);
    } catch (e) {
      console.warn(`  (browser detectors skipped: ${(e as Error).message})`);
    }
  }

  // 2. findings (validated)
  const findings = candidates
    .map((c, i) => toFinding(c, url, locale, i))
    .filter((f): f is Finding => f !== null);

  // 3. verdict (computed by code)
  const items = checklistFrom(findings);
  const verdict = computeVerdict(
    items,
    findings.map((f) => ({
      severity: f.severity,
      owner: f.owner,
      onCriticalFlow: f.onCriticalFlow,
      customerStatus: f.customerStatus,
    })),
  );

  // 4. store (org -> project -> environment -> scan -> findings -> page_result)
  const [org] = await db.insert(schema.organizations).values({ name: 'Local dev org' }).returning();
  const [project] = await db
    .insert(schema.projects)
    .values({ orgId: org!.id, name: input.target, baseUrls: [url], allowedHosts: [] })
    .returning();
  const [env] = await db
    .insert(schema.environments)
    .values({ projectId: project!.id, type: 'production', baseUrl: url })
    .returning();
  const [scan] = await db
    .insert(schema.scans)
    .values({
      projectId: project!.id,
      environmentId: env!.id,
      type: 'quick',
      status: 'done',
      profiles: ['P1'],
      verdict: verdict.verdict,
      verdictReasons: verdict.reasons,
      finishedAt: new Date(),
    })
    .returning();
  const [page] = await db
    .insert(schema.pages)
    .values({ projectId: project!.id, host: new URL(url.replace('file://', 'file://local/')).host || 'local', routePattern: '/', locale })
    .returning();
  await db.insert(schema.pageResults).values({
    scanId: scan!.id,
    pageId: page!.id,
    depth: 'full',
    status: findings.some((f) => f.severity === 'S1' || f.severity === 'S2') ? 'issues' : 'pass',
  });
  if (findings.length) {
    await db.insert(schema.findings).values(
      findings.map((f) => ({
        scanId: scan!.id,
        pageId: page!.id,
        fingerprint: f.fingerprint,
        type: f.type,
        title: f.title,
        url: f.url,
        category: f.category,
        severity: f.severity,
        confidence: f.confidence,
        oracle: f.oracle,
        owner: f.owner,
        onCriticalFlow: f.onCriticalFlow,
        env: f.env,
        steps: f.steps,
        expected: f.expected,
        actual: f.actual,
        reproductions: f.reproductions,
        fixHint: f.fixHint,
        deterministic: f.deterministic,
      })),
    );
  }

  // 5. report
  const reportData: ReportData = {
    target: input.target,
    scanDate: new Date().toISOString().slice(0, 10),
    verdict: verdict.verdict,
    verdictReasons: verdict.reasons,
    findings: findings.map((f) => ({
      severity: f.severity,
      title: f.title,
      url: f.url,
      oracle: f.oracle,
      category: f.category,
      fixHint: f.fixHint,
    })),
    coverage: { pagesTested: 1, pagesTotal: 1, notCovered: ['browser-only checks (axe, Lighthouse, responsive) — pending Playwright'] },
  };

  return {
    scanId: scan!.id,
    verdict,
    findingCount: findings.length,
    reportEn: renderReportHtml(reportData, 'en'),
    reportAr: renderReportHtml(reportData, 'ar'),
  };
}

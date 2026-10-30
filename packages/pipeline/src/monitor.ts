// Scheduled monitoring: re-scan a site every N hours and alert only when something changed
// (new or returning bugs, verdict change) — the "change-only" alerting customers asked
// competitors for. Due monitors are claimed atomically (FOR UPDATE SKIP LOCKED), so several
// workers never queue the same run twice.

import { schema, type Db } from '@proov/db';
import type { Storage } from '@proov/storage';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { purgeExpiredLogins } from './logins.js';
import { PlanLimitError } from './plan-limits.js';
import type { ScanOptions } from './project.js';
import { queueScan } from './worker.js';

/** Structural so the pipeline does not depend on a mail library (apps pass @proov/notify). */
export interface AlertSender {
  email(msg: { to: string; subject: string; text: string; html?: string }): Promise<void>;
  slack(webhookUrl: string, text: string): Promise<void>;
  teams(webhookUrl: string, title: string, text: string): Promise<void>;
}

export interface MonitorDeps {
  db: Db;
  /** For housekeeping: screenshots of expired test logins are deleted with them. */
  storage?: Storage;
  alerts?: AlertSender;
  publicBaseUrl: string;
  log?: (m: string) => void;
}

const VERDICT_LABEL: Record<string, string> = { ready: 'Ready', 'ready-with-risks': 'Ready with risks', 'not-ready': 'Not ready' };

export interface ChangeSummary {
  changed: boolean;
  subject: string;
  text: string;
}

export function summarizeChange(input: {
  target: string;
  status: string;
  verdict: string | null;
  previousVerdict: string | null;
  newBugs: { severity: string; title: string }[];
  regressed: { severity: string; title: string }[];
  fixedCount: number;
  error: string | null;
  link: string;
}): ChangeSummary {
  if (input.status === 'failed') {
    return {
      changed: true,
      subject: `Proov: scan of ${input.target} failed`,
      text: `The scheduled scan of ${input.target} could not run: ${input.error ?? 'unknown error'}.\n\nIf the site is down, your visitors see it too.\n\n${input.link}`,
    };
  }
  const verdictChanged = !!input.previousVerdict && input.previousVerdict !== input.verdict;
  const changed = verdictChanged || input.newBugs.length > 0 || input.regressed.length > 0;
  const v = VERDICT_LABEL[input.verdict ?? ''] ?? input.verdict ?? '—';
  const lines = [
    `${input.target} — ${v}${verdictChanged ? ` (was ${VERDICT_LABEL[input.previousVerdict!] ?? input.previousVerdict})` : ''}`,
    '',
    `${input.newBugs.length} new bug(s) · ${input.regressed.length} came back · ${input.fixedCount} fixed since the last scan`,
  ];
  const list = (title: string, items: { severity: string; title: string }[]) =>
    items.length ? ['', `${title}:`, ...items.slice(0, 10).map((b) => `  [${b.severity}] ${b.title}`), ...(items.length > 10 ? [`  … and ${items.length - 10} more`] : [])] : [];
  lines.push(...list('New', input.newBugs), ...list('Came back', input.regressed), '', `Full report: ${input.link}`);
  const worst = [...input.newBugs, ...input.regressed].map((b) => b.severity).sort()[0];
  return {
    changed,
    subject: changed
      ? `Proov: ${input.newBugs.length + input.regressed.length} new issue(s)${worst ? ` (worst ${worst})` : ''}${verdictChanged ? ` — now ${v}` : ''} on ${input.target}`
      : `Proov: no changes on ${input.target} (${v})`,
    text: lines.join('\n'),
  };
}

/** Queue a run for every monitor that is due and not already running. Returns queued scan ids. */
export async function runDueMonitors(deps: MonitorDeps): Promise<string[]> {
  const { db } = deps;
  const due = (await db.execute(sql`
    UPDATE monitors m SET next_run_at = now() + make_interval(hours => m.interval_hours), last_run_at = now()
    WHERE m.id IN (
      SELECT id FROM monitors
      WHERE enabled AND next_run_at <= now()
        AND (last_scan_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM scans s WHERE s.id = monitors.last_scan_id AND s.status IN ('queued', 'running')))
      ORDER BY next_run_at
      FOR UPDATE SKIP LOCKED
      LIMIT 20
    )
    RETURNING m.id, m.target, m.options, (SELECT p.org_id FROM projects p WHERE p.id = m.project_id) AS org_id
  `)) as unknown as { id: string; target: string; options: ScanOptions | null; org_id: string }[];
  const ids: string[] = [];
  for (const m of due) {
    // The monitor's own organization: its scans belong to the site the monitor watches. A run
    // over the plan is skipped (the usage line in the dashboard says why); the next one is due
    // at its usual time.
    let scanId: string;
    try {
      ({ scanId } = await queueScan(db, m.target, m.options ?? {}, { monitorId: m.id, orgId: m.org_id }));
    } catch (e) {
      if (!(e instanceof PlanLimitError)) throw e;
      deps.log?.(`  [monitor] ${m.target}: skipped — ${e.message}`);
      continue;
    }
    await db.update(schema.monitors).set({ lastScanId: scanId }).where(eq(schema.monitors.id, m.id));
    deps.log?.(`  [monitor] ${m.target}: queued scan ${scanId}`);
    ids.push(scanId);
  }
  return ids;
}

/** Send alerts for monitor scans that finished since the last check (each scan alerts once). */
export async function notifyFinishedMonitorScans(deps: MonitorDeps): Promise<number> {
  const { db } = deps;
  const rows = await db
    .select({ m: schema.monitors, s: schema.scans })
    .from(schema.monitors)
    .innerJoin(schema.scans, eq(schema.scans.id, schema.monitors.lastScanId))
    .where(
      and(
        inArray(schema.scans.status, ['done', 'failed']),
        sql`${schema.monitors.lastNotifiedScanId} IS DISTINCT FROM ${schema.monitors.lastScanId}`,
      ),
    );
  let sent = 0;
  for (const { m, s } of rows) {
    // Claim first so a crash between send and update can't spam; a failed send is logged.
    const claimed = await db
      .update(schema.monitors)
      .set({ lastNotifiedScanId: s.id })
      .where(and(eq(schema.monitors.id, m.id), sql`${schema.monitors.lastNotifiedScanId} IS DISTINCT FROM ${s.id}`))
      .returning({ id: schema.monitors.id });
    if (!claimed.length) continue;

    const findings = await db
      .select({ severity: schema.findings.severity, title: schema.findings.title, historyStatus: schema.findings.historyStatus, type: schema.findings.type })
      .from(schema.findings)
      .where(eq(schema.findings.scanId, s.id));
    const bugs = findings.filter((f) => f.type === 'bug');
    const previous = await db
      .select({ verdict: schema.scans.verdict })
      .from(schema.scans)
      .where(and(eq(schema.scans.monitorId, m.id), eq(schema.scans.status, 'done'), sql`${schema.scans.id} <> ${s.id}`))
      .orderBy(desc(schema.scans.createdAt))
      .limit(1);
    const cov = (s.coverage ?? {}) as Record<string, unknown>;
    const summary = summarizeChange({
      target: m.target,
      status: s.status,
      verdict: s.verdict,
      previousVerdict: previous[0]?.verdict ?? null,
      newBugs: bugs.filter((f) => f.historyStatus === 'new'),
      regressed: bugs.filter((f) => f.historyStatus === 'regressed'),
      fixedCount: ((cov['fixed'] as unknown[] | undefined) ?? []).length,
      error: s.error,
      link: `${deps.publicBaseUrl}/#/scan/${s.id}`,
    });
    if (!summary.changed && m.onlyChanges) continue;
    if (!deps.alerts) {
      deps.log?.(`  [monitor] ${m.target}: change detected but no alert sender configured`);
      continue;
    }
    if (m.notifyEmail) {
      await deps.alerts
        .email({ to: m.notifyEmail, subject: summary.subject, text: summary.text })
        .then(() => sent++)
        .catch((e: unknown) => deps.log?.(`  [monitor] email to ${m.notifyEmail} failed: ${(e as Error).message}`));
    }
    if (m.slackWebhook) {
      await deps.alerts
        .slack(m.slackWebhook, `*${summary.subject}*\n${summary.text}`)
        .then(() => sent++)
        .catch((e: unknown) => deps.log?.(`  [monitor] Slack alert for ${m.target} failed: ${(e as Error).message}`));
    }
    if (m.teamsWebhook) {
      await deps.alerts
        .teams(m.teamsWebhook, summary.subject, summary.text)
        .then(() => sent++)
        .catch((e: unknown) => deps.log?.(`  [monitor] Teams alert for ${m.target} failed: ${(e as Error).message}`));
    }
  }
  return sent;
}

/** Tick every `everyMs`: queue due runs, then alert on finished ones. */
export function startMonitorScheduler(deps: MonitorDeps & { everyMs?: number }): { stop: () => void } {
  // One tick at a time: slow alerts (a mail server, a webhook) must not stack ticks on each other.
  let ticking = false;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      await runDueMonitors(deps);
      await notifyFinishedMonitorScans(deps);
      const purged = await purgeExpiredLogins(deps.db, deps.storage ? { storage: deps.storage } : {});
      if (purged) deps.log?.(`  [logins] deleted ${purged} test login(s) whose keep period ended`);
    } catch (e) {
      deps.log?.(`  [monitor] scheduler error: ${(e as Error).message}`);
    } finally {
      ticking = false;
    }
  };
  const timer = setInterval(() => void tick(), deps.everyMs ?? 60_000);
  void tick();
  return { stop: () => clearInterval(timer) };
}

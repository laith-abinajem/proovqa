// The plan's limits (packages/core/src/plans.ts), checked before a scan starts, a monitor is
// added or a model is called, against the month's ledger in org_usage. A scan start and an AI
// reservation are each one conditional UPDATE, so two at once can never both take the last of
// a limit.

import { periodEnd, periodStart, planOf, type Plan } from '@proov/core';
import { schema, type Db } from '@proov/db';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import type { AlertSender } from './monitor.js';
import type { ScanOptions } from './project.js';

/** The AI gateway's Allowance (packages/ai-gateway/src/gateway.ts), which the pipeline does not
 *  import; apps/api/src/app.test.ts holds the two together. */
export interface MonthlyAllowance {
  reserve(usd: number): Promise<boolean>;
  settle(reservedUsd: number, actualUsd: number): Promise<void>;
}

/** A request the organization's plan does not cover; the message says so in plain words. */
export class PlanLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlanLimitError';
  }
}

/** The owner is told once a month when this share of the AI allowance is used. */
export const AI_WARN_AT = 0.8;

export async function planFor(db: Db, orgId: string): Promise<Plan> {
  const [org] = await db.select({ plan: schema.organizations.plan }).from(schema.organizations).where(eq(schema.organizations.id, orgId));
  if (!org) throw new Error(`organization ${orgId} not found`);
  return planOf(org.plan);
}

/** The plan of the organization a site belongs to. */
export async function planForProject(db: Db, projectId: string): Promise<Plan> {
  const [p] = await db.select({ orgId: schema.projects.orgId }).from(schema.projects).where(eq(schema.projects.id, projectId));
  if (!p) throw new Error(`project ${projectId} not found`);
  return planFor(db, p.orgId);
}

const monthOf = (orgId: string, start: Date) => and(eq(schema.orgUsage.orgId, orgId), eq(schema.orgUsage.periodStart, start));
const day = (d: Date) => d.toISOString().slice(0, 10);

const noScansLeft = (plan: Plan, now: Date) =>
  new PlanLimitError(`All ${plan.scansPerMonth} scans of this month on the ${plan.name} plan are used — scans start again on ${day(periodEnd(now))}, or change plan.`);

async function monthRow(db: Db, orgId: string, start: Date): Promise<void> {
  await db.insert(schema.orgUsage).values({ orgId, periodStart: start }).onConflictDoNothing();
}

/** Takes one of this month's scans, or refuses when none is left; pages over the plan come down to it.
 *  `release` gives the scan back when it could not be created after all. */
/** The pages a scan may ask for on `plan`: more than the plan allows is brought down to it, with a
 *  sentence saying so (the dashboard's Standard preset asks 40 pages; Free tests 25). */
export function fitPages(plan: Plan, options: ScanOptions): { options: ScanOptions; note?: string } {
  if (plan.pagesPerScan === null || options.maxPages === undefined || options.maxPages <= plan.pagesPerScan) return { options };
  return {
    options: { ...options, maxPages: plan.pagesPerScan, ...(options.maxFullPages !== undefined ? { maxFullPages: Math.min(options.maxFullPages, plan.pagesPerScan) } : {}) },
    note: `The ${plan.name} plan tests up to ${plan.pagesPerScan} pages per scan, so this scan tests ${plan.pagesPerScan} of the ${options.maxPages} asked for.`,
  };
}

export async function takeScan(db: Db, orgId: string, options: ScanOptions, now = new Date()): Promise<{ options: ScanOptions; note?: string; release: () => Promise<void> }> {
  const plan = await planFor(db, orgId);
  const fitted = fitPages(plan, options);
  const start = periodStart(now);
  await monthRow(db, orgId, start);
  const room = plan.scansPerMonth === null ? undefined : sql`${schema.orgUsage.scans} < ${plan.scansPerMonth}`;
  const [row] = await db
    .update(schema.orgUsage)
    .set({ scans: sql`${schema.orgUsage.scans} + 1` })
    .where(and(monthOf(orgId, start), room))
    .returning({ scans: schema.orgUsage.scans });
  if (!row) throw noScansLeft(plan, now);
  return {
    ...fitted,
    release: async () => {
      await db
        .update(schema.orgUsage)
        .set({ scans: sql`greatest(${schema.orgUsage.scans} - 1, 0)` })
        .where(monthOf(orgId, start));
    },
  };
}

/** A failed scan is never charged: it gives its scan back to the month it was taken from. Once
 *  only — the flag is cleared in the same statement that finds the scan — so a retried run that
 *  fails again gives nothing more. */
export async function giveScanBack(db: Db, scanId: string): Promise<void> {
  const [scan] = await db
    .update(schema.scans)
    .set({ counted: false })
    .where(and(eq(schema.scans.id, scanId), eq(schema.scans.counted, true)))
    .returning({ projectId: schema.scans.projectId, createdAt: schema.scans.createdAt });
  if (!scan) return;
  const [p] = await db.select({ orgId: schema.projects.orgId }).from(schema.projects).where(eq(schema.projects.id, scan.projectId));
  if (!p) return;
  await db
    .update(schema.orgUsage)
    .set({ scans: sql`greatest(${schema.orgUsage.scans} - 1, 0)` })
    .where(monthOf(p.orgId, periodStart(scan.createdAt)));
}

/** Refuses when this month's scans are used (without taking one: a monitor's run takes it). */
export async function assertScanLeft(db: Db, orgId: string, now = new Date()): Promise<void> {
  const u = await usageOf(db, orgId, now);
  if (u.plan.scansPerMonth !== null && u.scans >= u.plan.scansPerMonth) throw noScansLeft(u.plan, now);
}

/** Why `plan` cannot have one more monitor beside the `existing` ones (paused ones count), or null.
 *  The caller counts and inserts under one lock (apps/api orgLocked), so two at once cannot both fit. */
export function monitorRefusal(plan: Plan, existing: number): string | null {
  if (plan.monitors === null || existing < plan.monitors) return null;
  return `The ${plan.name} plan keeps ${plan.monitors} monitor${plan.monitors === 1 ? '' : 's'} — delete one first, or change plan.`;
}

export interface UsageNow {
  plan: Plan;
  periodStart: Date;
  periodEnd: Date;
  scans: number;
  monitors: number;
  aiUsd: number;
}

/** What the organization used this month, against its plan. */
export async function usageOf(db: Db, orgId: string, now = new Date()): Promise<UsageNow> {
  const plan = await planFor(db, orgId);
  const start = periodStart(now);
  const [row] = await db.select().from(schema.orgUsage).where(monthOf(orgId, start));
  const [m] = await db
    .select({ n: count() })
    .from(schema.monitors)
    .innerJoin(schema.projects, eq(schema.projects.id, schema.monitors.projectId))
    .where(eq(schema.projects.orgId, orgId));
  return { plan, periodStart: start, periodEnd: periodEnd(now), scans: row?.scans ?? 0, monitors: m?.n ?? 0, aiUsd: (row?.aiMicroUsd ?? 0) / 1e6 };
}

const micro = (usd: number) => Math.round(usd * 1e6);

/** The organization's monthly AI allowance, kept in org_usage, for the AI gateway. Owners get one
 *  email a month when 80% is used (with `alerts`). */
export function orgAllowance(db: Db, orgId: string, opts: { alerts?: Pick<AlertSender, 'email'>; now?: () => Date } = {}): MonthlyAllowance {
  const now = opts.now ?? (() => new Date());
  return {
    async reserve(usd) {
      const plan = await planFor(db, orgId);
      const start = periodStart(now());
      await monthRow(db, orgId, start);
      const fits = plan.aiUsdPerMonth === null ? undefined : sql`${schema.orgUsage.aiMicroUsd} + ${micro(usd)} <= ${micro(plan.aiUsdPerMonth)}`;
      const [row] = await db
        .update(schema.orgUsage)
        .set({ aiMicroUsd: sql`${schema.orgUsage.aiMicroUsd} + ${micro(usd)}`, aiCalls: sql`${schema.orgUsage.aiCalls} + 1` })
        .where(and(monthOf(orgId, start), fits))
        .returning({ ai: schema.orgUsage.aiMicroUsd });
      return Boolean(row);
    },

    async settle(reservedUsd, actualUsd) {
      const plan = await planFor(db, orgId);
      const start = periodStart(now());
      await monthRow(db, orgId, start);
      const [row] = await db
        .update(schema.orgUsage)
        .set({ aiMicroUsd: sql`greatest(${schema.orgUsage.aiMicroUsd} + ${micro(actualUsd) - micro(reservedUsd)}, 0)` })
        .where(monthOf(orgId, start))
        .returning({ ai: schema.orgUsage.aiMicroUsd });
      if (!row || plan.aiUsdPerMonth === null || !opts.alerts) return;
      if (row.ai < micro(plan.aiUsdPerMonth * AI_WARN_AT)) return;
      // Claimed before sending, so two calls crossing the line together send one email.
      const [claimed] = await db
        .update(schema.orgUsage)
        .set({ aiWarnedAt: new Date() })
        .where(and(monthOf(orgId, start), isNull(schema.orgUsage.aiWarnedAt)))
        .returning({ at: schema.orgUsage.aiWarnedAt });
      if (!claimed) return;
      const owners = await db
        .select({ email: schema.users.email })
        .from(schema.memberships)
        .innerJoin(schema.users, eq(schema.users.id, schema.memberships.userId))
        .where(and(eq(schema.memberships.orgId, orgId), eq(schema.memberships.role, 'owner')));
      const used = `$${(row.ai / 1e6).toFixed(2)} of $${plan.aiUsdPerMonth.toFixed(2)}`;
      for (const o of owners) {
        await opts.alerts.email({
          to: o.email,
          subject: `Proov: ${Math.round(AI_WARN_AT * 100)}% of this month's AI allowance is used`,
          text: `Your ${plan.name} plan has used ${used} of AI this month. At 100% the AI steps stop until ${day(periodEnd(now()))} — every check without AI keeps running, and reports name what was skipped. A plan change lifts the limit at once.`,
        });
      }
    },
  };
}

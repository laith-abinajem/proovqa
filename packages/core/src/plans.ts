// Plans and what each allows per month. The prices and limits are pilot hypotheses
// (docs/01-product.md § Pricing hypotheses) until the founder sets them; this table is the one
// place they live. Enforced in packages/pipeline/src/plan-limits.ts before a scan starts, a
// monitor is added or a model is called.

export type PlanId = 'free' | 'monitor' | 'pro' | 'team' | 'internal';

export interface Plan {
  id: PlanId;
  name: string;
  nameAr: string;
  /** Monthly price in USD; null = not sold. */
  priceUsd: number | null;
  /** Scans started per month — dashboard, CLI, CI, MCP and monitor runs together; null = no limit. */
  scansPerMonth: number | null;
  /** Pages one scan may test; null = no limit beyond the scanner's own. */
  pagesPerScan: number | null;
  /** Monitors the organization may keep, paused ones included; null = no limit. */
  monitors: number | null;
  /** Monthly AI allowance in USD (01 § Pricing rules: AI cost never passes what the plan earns);
   *  null = no monthly limit (the per-scan budget still applies). */
  aiUsdPerMonth: number | null;
}

/** The share of a plan's price its AI allowance may spend. */
export const AI_SHARE_OF_PRICE = 0.2;

const sold = (id: PlanId, name: string, nameAr: string, priceUsd: number, scansPerMonth: number, pagesPerScan: number, monitors: number): Plan => ({
  id,
  name,
  nameAr,
  priceUsd,
  scansPerMonth,
  pagesPerScan,
  monitors,
  aiUsdPerMonth: Math.round(priceUsd * AI_SHARE_OF_PRICE * 100) / 100,
});

export const PLANS: Record<PlanId, Plan> = {
  // Free earns nothing, so it gets no AI: every check without AI still runs.
  free: { id: 'free', name: 'Free', nameAr: 'مجاني', priceUsd: null, scansPerMonth: 10, pagesPerScan: 25, monitors: 1, aiUsdPerMonth: 0 },
  monitor: sold('monitor', 'Monitor', 'مراقبة', 49, 100, 100, 3),
  pro: sold('pro', 'Pro', 'احترافي', 149, 300, 300, 10),
  team: sold('team', 'Team', 'فريق', 499, 1000, 1000, 30),
  // Proov's own workspaces; set by hand, never sold.
  internal: { id: 'internal', name: 'Internal', nameAr: 'داخلي', priceUsd: null, scansPerMonth: null, pagesPerScan: null, monitors: null, aiUsdPerMonth: null },
};

/** The plan an organization is on; an id not in the table is a data error, not a free plan. */
export function planOf(id: string): Plan {
  const plan = (PLANS as Record<string, Plan | undefined>)[id];
  if (!plan) throw new Error(`unknown plan "${id}" — plans are listed in packages/core/src/plans.ts`);
  return plan;
}

/** The month a usage count belongs to: the first instant of the UTC calendar month. */
export function periodStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function periodEnd(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

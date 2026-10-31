// "Not a bug here" lessons (02 § Experience library, negative patterns), the AI-free part: every
// "Not a bug" and every confirmation people give a finding is counted per rule and per kind of
// site — its platform ("platform:shopify") and its profile ("profile:P4"). A rule people keep
// calling "Not a bug" on one kind of site is shown there under "Needs review", with the reason,
// instead of as a bug: one site's wrong alarm teaches every scan of that kind of site. Counts
// only — no title, address or text from anyone's site is shared.

import { schema, type Db } from '@proov/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { GroupedFinding } from './findings.js';

/** How many "Not a bug" judgements on one kind of site, and how many times more than the
 *  confirmations, before a rule is shown there for review. */
export const NOT_HERE = { minRejected: 5, timesConfirmed: 3 };

export interface ReviewReason {
  kind: 'rejected-here';
  context: string;
  rejected: number;
  approved: number;
}

export interface ContextStat {
  context: string;
  approved: number;
  rejected: number;
}

/** The kinds of site a scan's profile belongs to. */
export function contextsOf(profile: { platform?: string | null; primary?: string | null } | null | undefined): string[] {
  const out: string[] = [];
  if (profile?.platform) out.push(`platform:${profile.platform.toLowerCase()}`);
  if (profile?.primary) out.push(`profile:${profile.primary}`);
  return out;
}

/** The kind of site where people most clearly said "Not a bug", or null when none passes the bar. */
export function notHere(stats: ContextStat[]): ReviewReason | null {
  const passing = stats.filter((s) => s.rejected >= NOT_HERE.minRejected && s.rejected >= NOT_HERE.timesConfirmed * Math.max(s.approved, 1));
  passing.sort((a, b) => b.rejected / Math.max(b.approved, 1) - a.rejected / Math.max(a.approved, 1));
  const s = passing[0];
  return s ? { kind: 'rejected-here', context: s.context, rejected: s.rejected, approved: s.approved } : null;
}

const PROFILE_NAME: Record<string, { en: string; ar: string }> = {
  P1: { en: 'small sites', ar: 'المواقع الصغيرة' },
  P2: { en: 'content sites', ar: 'مواقع المحتوى' },
  P3: { en: 'online shops', ar: 'المتاجر الإلكترونية' },
  P4: { en: 'apps and dashboards', ar: 'التطبيقات ولوحات التحكم' },
};

/** "Shopify sites" / "online shops", in both languages. */
export function contextName(context: string): { en: string; ar: string } {
  const [kind, value = ''] = context.split(':');
  if (kind === 'profile') return PROFILE_NAME[value] ?? { en: `${value} sites`, ar: `مواقع ${value}` };
  const name = value.charAt(0).toUpperCase() + value.slice(1);
  return { en: `${name} sites`, ar: `مواقع ${name}` };
}

/** Bug findings whose rule people keep calling "Not a bug" on this kind of site move to "Needs
 *  review" with the reason. Returns how many moved. */
export async function applyLessons(db: Db, groups: GroupedFinding[], contexts: string[]): Promise<number> {
  const bugs = groups.filter((g) => g.finding.type === 'bug');
  if (!bugs.length || !contexts.length) return 0;
  const S = schema.ruleContextStats;
  const rows = await db
    .select({ ruleId: S.ruleId, context: S.context, approved: S.approved, rejected: S.rejected })
    .from(S)
    .where(and(inArray(S.ruleId, [...new Set(bugs.map((g) => g.ruleId))]), inArray(S.context, contexts)));
  let moved = 0;
  for (const g of bugs) {
    const reason = notHere(rows.filter((r) => r.ruleId === g.ruleId));
    if (!reason) continue;
    g.finding.type = 'needs-review';
    g.finding.confidence = 'low';
    g.reviewReason = reason;
    moved++;
  }
  return moved;
}

/** Moves one finding's judgement in the per-kind-of-site counts, as issue_patterns does for the
 *  rule: from its old side ("approved" / "rejected" / none) to its new one. */
export async function countJudgement(db: Db, ruleId: string, contexts: string[], from: 'approved' | 'rejected' | null, to: 'approved' | 'rejected' | null): Promise<void> {
  if (from === to || !contexts.length) return;
  const S = schema.ruleContextStats;
  for (const context of contexts) {
    if (from) await db.update(S).set({ [from]: sql`greatest(${S[from]} - 1, 0)`, updatedAt: new Date() }).where(and(eq(S.ruleId, ruleId), eq(S.context, context)));
    if (to) {
      await db
        .insert(S)
        .values({ ruleId, context, [to]: 1 })
        .onConflictDoUpdate({ target: [S.ruleId, S.context], set: { [to]: sql`${S[to]} + 1`, updatedAt: new Date() } });
    }
  }
}

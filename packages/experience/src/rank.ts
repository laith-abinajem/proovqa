// Learning per group, not per report: labelled reports are counted by what the user saw, and the
// groups are ranked by what a new check would win — reports an outside tester could catch that
// Proov misses or only partly catches. The biggest such group is the next check to build. Grows
// with the number of groups, not of reports. AI-free.

import type { Label } from './corpus.js';

export interface GroupStat {
  group: string;
  reports: number;
  caught: number;
  partly: number;
  missed: number;
  /** Missed or partly caught, and detectable from outside: what a new check could win. */
  winnable: number;
  /** Reports per kind of site (crm, clinic, …). */
  kinds: Record<string, number>;
}

/** Counts labels into groups (one pass, any number of labels). */
export class GroupCounter {
  private readonly groups = new Map<string, GroupStat>();
  notBugs = 0;

  add(l: Label): void {
    if (l.notABug) {
      this.notBugs++;
      return;
    }
    const g = this.groups.get(l.group) ?? { group: l.group, reports: 0, caught: 0, partly: 0, missed: 0, winnable: 0, kinds: {} };
    g.reports++;
    if (l.caught === 'yes') g.caught++;
    else if (l.caught === 'partly') g.partly++;
    else g.missed++;
    if (l.caught !== 'yes' && l.detectable) g.winnable++;
    if (l.kind) g.kinds[l.kind] = (g.kinds[l.kind] ?? 0) + 1;
    this.groups.set(l.group, g);
  }

  /** Groups by what a new check could win, most first; ties by size. */
  ranked(): GroupStat[] {
    return [...this.groups.values()].sort((a, b) => b.winnable - a.winnable || b.reports - a.reports);
  }
}

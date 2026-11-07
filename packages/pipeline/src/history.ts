// History oracle: compare this scan's findings with the project's previous scans.
//   existing  — was in the previous scan too
//   regressed — was gone in the previous scan but seen in an older one (it came back)
//   new       — never seen before
//   fixed     — in the previous scan, and not in this one although its page was looked at again

import { schema, type Db } from '@proov/db';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';

export interface HistoryBase {
  previousScanId: string | null;
  previous: Map<string, string>; // fingerprint -> title
  older: Set<string>;
  /** The page each finding of the previous scan was on. */
  previousUrl: Map<string, string>;
}

export async function loadHistory(db: Db, projectId: string, currentScanId: string): Promise<HistoryBase> {
  const prior = await db
    .select({ id: schema.scans.id })
    .from(schema.scans)
    .where(and(eq(schema.scans.projectId, projectId), eq(schema.scans.status, 'done'), ne(schema.scans.id, currentScanId)))
    .orderBy(desc(schema.scans.finishedAt))
    .limit(5);
  if (prior.length === 0) return { previousScanId: null, previous: new Map(), older: new Set(), previousUrl: new Map() };
  const ids = prior.map((p) => p.id);
  const rows = await db
    .select({ scanId: schema.findings.scanId, fp: schema.findings.fingerprint, title: schema.findings.title, type: schema.findings.type, url: schema.findings.url })
    .from(schema.findings)
    .where(inArray(schema.findings.scanId, ids));
  const previous = new Map<string, string>();
  const older = new Set<string>();
  const previousUrl = new Map<string, string>();
  for (const r of rows) {
    if (r.type === 'needs-review') continue;
    if (r.scanId === ids[0]) {
      previous.set(r.fp, r.title);
      previousUrl.set(r.fp, r.url);
    } else older.add(r.fp);
  }
  return { previousScanId: ids[0]!, previous, older, previousUrl };
}

export function classify(fp: string, h: HistoryBase): 'new' | 'existing' | 'regressed' {
  if (h.previous.has(fp)) return 'existing';
  if (h.older.has(fp)) return 'regressed';
  return 'new';
}

/** Not seen is not fixed: a smaller scan, or one stopped early, may never have looked at its page. */
export function fixedSince(current: Set<string>, h: HistoryBase, lookedAt: (url: string) => boolean): { fingerprint: string; title: string }[] {
  return [...h.previous.entries()].filter(([fp]) => !current.has(fp) && lookedAt(h.previousUrl.get(fp) ?? '')).map(([fingerprint, title]) => ({ fingerprint, title }));
}

// History oracle: compare this scan's findings with the project's previous scans.
//   existing  — was in the previous scan too
//   regressed — was gone in the previous scan but seen in an older one (it came back)
//   new       — never seen before
//   fixed     — in the previous scan, not in this one

import { schema, type Db } from '@proov/db';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';

export interface HistoryBase {
  previousScanId: string | null;
  previous: Map<string, string>; // fingerprint -> title
  older: Set<string>;
}

export async function loadHistory(db: Db, projectId: string, currentScanId: string): Promise<HistoryBase> {
  const prior = await db
    .select({ id: schema.scans.id })
    .from(schema.scans)
    .where(and(eq(schema.scans.projectId, projectId), eq(schema.scans.status, 'done'), ne(schema.scans.id, currentScanId)))
    .orderBy(desc(schema.scans.finishedAt))
    .limit(5);
  if (prior.length === 0) return { previousScanId: null, previous: new Map(), older: new Set() };
  const ids = prior.map((p) => p.id);
  const rows = await db
    .select({ scanId: schema.findings.scanId, fp: schema.findings.fingerprint, title: schema.findings.title, type: schema.findings.type })
    .from(schema.findings)
    .where(inArray(schema.findings.scanId, ids));
  const previous = new Map<string, string>();
  const older = new Set<string>();
  for (const r of rows) {
    if (r.type === 'needs-review') continue;
    if (r.scanId === ids[0]) previous.set(r.fp, r.title);
    else older.add(r.fp);
  }
  return { previousScanId: ids[0]!, previous, older };
}

export function classify(fp: string, h: HistoryBase): 'new' | 'existing' | 'regressed' {
  if (h.previous.has(fp)) return 'existing';
  if (h.older.has(fp)) return 'regressed';
  return 'new';
}

export function fixedSince(current: Set<string>, h: HistoryBase): { fingerprint: string; title: string }[] {
  return [...h.previous.entries()].filter(([fp]) => !current.has(fp)).map(([fingerprint, title]) => ({ fingerprint, title }));
}

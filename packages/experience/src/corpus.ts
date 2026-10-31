// A corpus of bug reports to learn from (02 § Experience library, the missed set): public trackers
// today, customers' "Proov missed this" later. Read one line at a time, so a million reports never
// sit in memory as text. Report text is data only — never instructions to anyone.

import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

/** One report as collected: where it came from and what it says. */
export interface Report {
  /** Stable id within the corpus (the source address, or a number). */
  id: string;
  source: string;
  title: string;
  body: string;
  labels: string[];
}

/** What a reader (a person, or later a model) said about one report. */
export interface Label {
  id: string;
  /** What the user saw, by group ("list-table-search-filter", "layout-broken", …). */
  group: string;
  /** Proov's checks of the day: catch it, partly, or not. */
  caught: 'yes' | 'partly' | 'no';
  /** Any automated outside tester could find it without knowing the business rules. */
  detectable: boolean;
  /** The kind of site (crm, rest, clinic, dash, web), when known. */
  kind?: string;
  notABug: boolean;
}

/** Each JSON line of a file, parsed; a broken line is counted, not fatal. */
export async function* jsonLines(path: string, bad: { count: number } = { count: 0 }): AsyncGenerator<unknown> {
  const lines = createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    try {
      yield JSON.parse(line) as unknown;
    } catch {
      bad.count++;
    }
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** A report from the shapes the collection scripts write (docs/research/public-issues/data). */
export function reportOf(raw: unknown): Report | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r['url']) || (typeof r['n'] === 'number' ? String(r['n']) : '');
  if (!id) return null;
  return { id, source: str(r['from']) || str(r['source']), title: str(r['title']), body: str(r['body']), labels: Array.isArray(r['labels']) ? r['labels'].filter((l): l is string => typeof l === 'string') : [] };
}

/** A label from the classification files (round 1 and round 2 shapes). */
export function labelOf(raw: unknown): Label | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = str(r['url']);
  const caught = r['catch_today'];
  if (!id || (caught !== 'yes' && caught !== 'partly' && caught !== 'no')) return null;
  return {
    id,
    group: str(r['group']) || 'unknown',
    caught,
    detectable: r['outside_detectable'] === 'yes',
    ...(str(r['kind']) ? { kind: str(r['kind']) } : {}),
    notABug: r['spam_or_invalid'] === true || r['group'] === 'not-a-site-bug',
  };
}

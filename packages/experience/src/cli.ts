// pnpm --filter @proov/experience learn --reports a.jsonl[,b.jsonl] [--labels x.jsonl[,y.json]] [--audit out.jsonl]
// Reads a corpus of bug reports (and the labels a reader gave them), and prints what can be
// learned: how many were not bugs, how many were duplicates, the groups ranked by what a new check
// would win, and — with --audit — the random sample a person checks before the labels are used.

import { readFileSync, writeFileSync } from 'node:fs';
import { auditSample } from './audit.js';
import { jsonLines, labelOf, reportOf, type Label, type Report } from './corpus.js';
import { Deduper } from './dedupe.js';
import { GroupCounter } from './rank.js';
import { notABug } from './triage.js';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const files = (v: string | undefined) => (v ? v.split(',').filter(Boolean) : []);

/** JSON lines, or one JSON array (small files). */
async function* records(path: string, bad: { count: number }): AsyncGenerator<unknown> {
  if (path.endsWith('.json')) {
    const all = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    if (Array.isArray(all)) yield* all;
    return;
  }
  yield* jsonLines(path, bad);
}

async function main(): Promise<void> {
  const reportFiles = files(arg('reports'));
  if (!reportFiles.length) throw new Error('give --reports <file.jsonl>[,<file>…]');
  const bad = { count: 0 };
  const dedupe = new Deduper();
  const kept = new Map<string, Pick<Report, 'title'>>();
  let read = 0;
  let notBugs = 0;
  for (const f of reportFiles) {
    for await (const raw of records(f, bad)) {
      const r = reportOf(raw);
      if (!r) continue;
      read++;
      if (notABug(r)) {
        notBugs++;
        continue;
      }
      if (dedupe.add(r.id, `${r.title}\n${r.body}`)) kept.set(r.id, { title: r.title });
    }
  }
  const d = dedupe.result;
  console.log(`Reports read: ${read}${bad.count ? ` (${bad.count} unreadable lines)` : ''}`);
  console.log(`Plainly not bugs (labels, titles): ${notBugs}`);
  console.log(`Duplicates: ${d.exact} exact, ${d.near} near — ${kept.size} left to learn from`);

  const labelFiles = files(arg('labels'));
  if (!labelFiles.length) return;
  const counter = new GroupCounter();
  const labelled: Label[] = [];
  for (const f of labelFiles) {
    for await (const raw of records(f, bad)) {
      const l = labelOf(raw);
      if (!l || !kept.has(l.id)) continue;
      counter.add(l);
      labelled.push(l);
    }
  }
  console.log(`\nLabelled: ${labelled.length} (the reader called ${counter.notBugs} of them not a bug)`);
  console.log('Groups by what a new check would win (missed or partly caught, detectable from outside):');
  for (const g of counter.ranked().slice(0, 15)) {
    console.log(`  ${String(g.winnable).padStart(5)} winnable of ${String(g.reports).padStart(5)}  ${g.group}  (caught ${g.caught}, partly ${g.partly}, missed ${g.missed})`);
  }

  const out = arg('audit');
  if (out) {
    const byId = new Map(labelled.map((l) => [l.id, l]));
    const sample = auditSample([...byId.keys()]);
    writeFileSync(out, sample.map((id) => JSON.stringify({ id, title: kept.get(id)?.title, label: byId.get(id), right: null })).join('\n') + '\n');
    console.log(`\nAudit sample: ${sample.length} labels written to ${out} — set "right" to true or false for each, then judge the batch.`);
  }
}

main().catch((e: unknown) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});

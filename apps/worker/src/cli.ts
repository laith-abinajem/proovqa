// Local scan CLI:  pnpm --filter @proov/worker scan <url|file>
// Runs the pipeline, stores results in the local Postgres, writes reports to ./out/.

import { mkdirSync, writeFileSync } from 'node:fs';
import { loadConfig } from '@proov/config';
import { runScan } from '@proov/pipeline';

const target = process.argv[2];
if (!target) {
  console.error('usage: scan <url|file>');
  process.exit(1);
}

const cfg = loadConfig();
console.log(`\n▶ scanning: ${target}`);

const out = await runScan({ target, databaseUrl: cfg.DATABASE_URL });

mkdirSync('out', { recursive: true });
writeFileSync('out/report-en.html', out.reportEn);
writeFileSync('out/report-ar.html', out.reportAr);

const V = { ready: '🟢 Ready', 'ready-with-risks': '🟡 Ready with risks', 'not-ready': '🔴 Not ready' };
console.log(`\n  scan id:   ${out.scanId}`);
console.log(`  verdict:   ${V[out.verdict.verdict]}`);
console.log(`  findings:  ${out.findingCount}`);
for (const r of out.verdict.reasons) console.log(`             · ${r}`);
console.log(`\n  reports:   out/report-en.html · out/report-ar.html`);
console.log(`  stored in: Postgres (scans, findings, page_results)\n`);

process.exit(0); // the postgres.js pool keeps the event loop alive; exit cleanly

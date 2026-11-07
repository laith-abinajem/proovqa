// Proov worker / CLI.
//   pnpm --filter @proov/worker scan <url|file> [--pages 40] [--full 10]   run one scan now
//   pnpm --filter @proov/worker start                                        queue worker + monitor scheduler
// Results go to Postgres + object storage; `scan` also writes reports to ./out/.

import { mkdirSync, writeFileSync } from 'node:fs';
import { scanAi } from '@proov/ai-gateway';
import { MailpitInbox, vaultKeyFrom } from '@proov/auth-kit';
import { hasAiKey, inboxUrl, loadConfig } from '@proov/config';
import { createDb } from '@proov/db';
import { createNotifier } from '@proov/notify';
import { buildReportData, createScan, orgAllowance, runScan, shutDownWithin, startMonitorScheduler, startWorker, type ScanOptions } from '@proov/pipeline';
import { renderReportHtml } from '@proov/report';
import { createStorage } from '@proov/storage';
import { commentOnIssueChecked, findTicketChecked, type TrackerConfig } from '@proov/trackers';
import { guardedFetch } from '@proov/safety';

const cfg = loadConfig();
const db = createDb(cfg.DATABASE_URL);
const storage = createStorage({
  driver: cfg.STORAGE_DRIVER,
  fsRoot: cfg.STORAGE_FS_ROOT,
  s3: { endpoint: cfg.S3_ENDPOINT, accessKey: cfg.S3_ACCESS_KEY, secretKey: cfg.S3_SECRET_KEY, bucket: cfg.S3_BUCKET },
});
const alerts = createNotifier({ smtpHost: cfg.SMTP_HOST, smtpPort: cfg.SMTP_PORT, from: cfg.SMTP_FROM, fetchImpl: guardedFetch({ allowPrivate: cfg.LOCAL_DEV_TRUST_TARGETS }) });
const runOpts = {
  db,
  storage,
  trustTargets: cfg.LOCAL_DEV_TRUST_TARGETS,
  userAgent: cfg.SCANNER_USER_AGENT,
  defaults: { maxPages: cfg.SCAN_MAX_PAGES, maxFullPages: cfg.SCAN_MAX_FULL_PAGES },
  pageConcurrency: cfg.SCAN_PAGE_CONCURRENCY,
  vaultKey: vaultKeyFrom(cfg.VAULT_KEY),
  ...(inboxUrl(cfg) ? { inbox: { inbox: new MailpitInbox(inboxUrl(cfg)!), domain: cfg.INBOX_DOMAIN } } : {}),
  ...(cfg.ANTHROPIC_API_KEY && hasAiKey(cfg) ? { ai: scanAi(cfg.ANTHROPIC_API_KEY, (orgId) => orgAllowance(db, orgId, { alerts })) } : {}),
  findTicket: (config: unknown, texts: string[]) => findTicketChecked(config as TrackerConfig, texts),
  commentOnTicket: (config: unknown, key: string, markdown: string) => commentOnIssueChecked(config as TrackerConfig, key, markdown),
  reportUrl: (scanId: string) => `${cfg.PUBLIC_BASE_URL}/#/scan/${scanId}`,
};

const [cmd, ...rest] = process.argv.slice(2);

function flag(name: string): number | undefined {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 && rest[i + 1] ? Number(rest[i + 1]) : undefined;
}

if (cmd === 'start') {
  console.log(`\n  Proov worker started (storage: ${cfg.STORAGE_DRIVER}) — waiting for scans…\n`);
  const w = startWorker({ ...runOpts, concurrency: cfg.WORKER_CONCURRENCY, scanMaxMs: cfg.SCAN_MAX_MINUTES * 60_000 });
  const monitors = startMonitorScheduler({ db, storage, alerts, publicBaseUrl: cfg.PUBLIC_BASE_URL, log: (m) => console.log(m) });
  const stop = async () => {
    monitors.stop();
    await w.stop();
  };
  process.on('SIGINT', () => shutDownWithin(stop));
  process.on('SIGTERM', () => shutDownWithin(stop));
} else if (cmd === 'scan' && rest[0]) {
  const target = rest[0];
  const options: ScanOptions = {};
  const pages = flag('pages');
  const full = flag('full');
  if (pages) options.maxPages = pages;
  if (full !== undefined) options.maxFullPages = full;
  console.log(`\n▶ scanning: ${target}`);
  const scanId = await createScan(db, target, options);
  const t0 = Date.now();
  const out = await runScan(scanId, runOpts);
  if (out.status === 'failed') {
    console.error(`\n  ✗ ${out.error}\n`);
    process.exit(1);
  }
  // Reports with screenshots embedded, so the files work on their own.
  const toDataUri = async (key: string) => {
    const o = await storage.get(key);
    return o ? `data:${o.contentType};base64,${o.body.toString('base64')}` : '';
  };
  const data = await buildReportData(db, scanId, { assetSrc: toDataUri });
  mkdirSync('out', { recursive: true });
  if (data) {
    writeFileSync('out/report-en.html', renderReportHtml(data, 'en'));
    writeFileSync('out/report-ar.html', renderReportHtml(data, 'ar'));
    writeFileSync('out/owner-en.html', renderReportHtml(data, 'en', { mode: 'owner', theme: 'light' }));
    writeFileSync('out/owner-ar.html', renderReportHtml(data, 'ar', { mode: 'owner', theme: 'light' }));
  }
  const V = { ready: '🟢 Ready', 'ready-with-risks': '🟡 Ready with risks', 'not-ready': '🔴 Not ready' } as const;
  console.log(`\n  scan id:   ${scanId}  (${Math.round((Date.now() - t0) / 1000)}s)`);
  console.log(`  verdict:   ${out.verdict ? V[out.verdict.verdict] : '—'}`);
  console.log(`  pages:     ${out.pagesTested} tested`);
  console.log(`  findings:  ${out.findingCount}`);
  for (const r of out.verdict?.reasons ?? []) console.log(`             · ${r}`);
  console.log(`\n  reports:   out/report-en.html · report-ar.html · owner-en.html · owner-ar.html\n`);
  process.exit(0);
} else {
  console.log('usage:\n  scan <url|file> [--pages N] [--full N]\n  start            (queue worker + monitor scheduler)');
  process.exit(1);
}

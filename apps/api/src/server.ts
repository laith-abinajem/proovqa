// Local API + dashboard. Run: pnpm dev  (or pnpm --filter @proov/api start). The routes are in
// app.ts (buildApp); this file loads the config, builds the app, starts the embedded worker and
// monitor scheduler, and listens.

import { scanAi } from '@proov/ai-gateway';
import { MailpitInbox, vaultKeyFrom } from '@proov/auth-kit';
import { hasAiKey, inboxUrl, loadConfig } from '@proov/config';
import { createDb } from '@proov/db';
import { createNotifier } from '@proov/notify';
import { orgAllowance, shutDownWithin, startMonitorScheduler, startWorker } from '@proov/pipeline';
import { createStorage } from '@proov/storage';
import { commentOnIssueChecked, findTicketChecked, type TrackerConfig } from '@proov/trackers';
import { buildApp } from './app.js';
import { breachCount } from './auth.js';
import type { ApiContext } from './context.js';
import { guardedFetch } from '@proov/safety';

const cfg = loadConfig();
const db = createDb(cfg.DATABASE_URL);
const storage = createStorage({
  driver: cfg.STORAGE_DRIVER,
  fsRoot: cfg.STORAGE_FS_ROOT,
  s3: { endpoint: cfg.S3_ENDPOINT, accessKey: cfg.S3_ACCESS_KEY, secretKey: cfg.S3_SECRET_KEY, bucket: cfg.S3_BUCKET },
});
const port = cfg.API_PORT;
const vaultKey = vaultKeyFrom(cfg.VAULT_KEY);
const mailUrl = inboxUrl(cfg);
const inbox = mailUrl ? { inbox: new MailpitInbox(mailUrl), domain: cfg.INBOX_DOMAIN } : undefined;
const ctx: Omit<ApiContext, 'systemDb'> = { cfg, db, storage, vaultKey, ...(inbox ? { inbox } : {}), breaches: (password) => breachCount(password) };
const alerts = createNotifier({ smtpHost: cfg.SMTP_HOST, smtpPort: cfg.SMTP_PORT, from: cfg.SMTP_FROM, fetchImpl: guardedFetch({ allowPrivate: cfg.LOCAL_DEV_TRUST_TARGETS }) });

const runOpts = {
  db,
  storage,
  trustTargets: cfg.LOCAL_DEV_TRUST_TARGETS,
  userAgent: cfg.SCANNER_USER_AGENT,
  defaults: { maxPages: cfg.SCAN_MAX_PAGES, maxFullPages: cfg.SCAN_MAX_FULL_PAGES },
  pageConcurrency: cfg.SCAN_PAGE_CONCURRENCY,
  vaultKey,
  ...(inbox ? { inbox } : {}),
  ...(cfg.ANTHROPIC_API_KEY && hasAiKey(cfg) ? { ai: scanAi(cfg.ANTHROPIC_API_KEY, (orgId) => orgAllowance(db, orgId, { alerts })) } : {}),
  findTicket: (config: unknown, texts: string[]) => findTicketChecked(config as TrackerConfig, texts),
  commentOnTicket: (config: unknown, key: string, markdown: string) => commentOnIssueChecked(config as TrackerConfig, key, markdown),
  reportUrl: (scanId: string) => `${cfg.PUBLIC_BASE_URL}/#/scan/${scanId}`,
};

const { app, close } = await buildApp(ctx, alerts);

// ---- start ------------------------------------------------------------------------------------
// The port first: a scan is taken from the queue only by a process that is serving.
try {
  await app.listen({ port, host: '0.0.0.0' });
} catch (e) {
  console.error(`  Proov could not listen on port ${port}: ${(e as Error).message}`);
  process.exit(1);
}
const worker = cfg.EMBEDDED_WORKER ? startWorker({ ...runOpts, concurrency: cfg.WORKER_CONCURRENCY, scanMaxMs: cfg.SCAN_MAX_MINUTES * 60_000, log: (m) => console.log(m) }) : null;
const monitors = cfg.EMBEDDED_WORKER ? startMonitorScheduler({ db, storage, alerts, publicBaseUrl: cfg.PUBLIC_BASE_URL, log: (m) => console.log(m) }) : null;
console.log(`\n  Proov dashboard → http://localhost:${port}`);
console.log(
  `  worker: ${worker ? `embedded (${cfg.WORKER_CONCURRENCY} scans × ${cfg.SCAN_PAGE_CONCURRENCY} pages at a time)` : 'external (run pnpm worker)'} · storage: ${cfg.STORAGE_DRIVER} · dev trust: ${cfg.LOCAL_DEV_TRUST_TARGETS}\n`,
);

const shutdown = async () => {
  monitors?.stop();
  await worker?.stop();
  await close();
};
process.on('SIGINT', () => shutDownWithin(shutdown));
process.on('SIGTERM', () => shutDownWithin(shutdown));

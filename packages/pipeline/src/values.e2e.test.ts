// End to end (needs Postgres and Chromium): the invoices project, signed in. Invoice 8 shows one total on
// the list and another on its own page; with that bug off, a scan must stay quiet about amounts.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vaultKeyFrom } from '@proov/auth-kit';
import { createDb, schema } from '@proov/db';
import { createStorage } from '@proov/storage';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { saveLogin } from './logins.js';
import { createScan, getOrCreateProject } from './project.js';
import { runScan } from './scan.js';
import { freshSite, TEST_DB_URL } from './test-db.js';
import { ACCOUNTS, NO_BUGS, startInvoicesApp, type InvoicesApp } from './zoo-invoices.js';

const db = createDb(TEST_DB_URL);
const vaultKey = vaultKeyFrom('e2e-vault-key-0123456789abcdef0123');
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-values-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });

let app: InvoicesApp | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function scan(totalsDiffer: boolean) {
  app = await startInvoicesApp({ ...NO_BUGS, totalsDiffer });
  await freshSite(db, app.base);
  const { projectId } = await getOrCreateProject(db, `${app.base}/`);
  await saveLogin(db, vaultKey, projectId, { role: 'admin', loginUrl: `${app.base}/login`, username: ACCOUNTS.admin.email, password: ACCOUNTS.admin.password, keepDays: 7 });
  const scanId = await createScan(db, `${app.base}/`, { maxPages: 8, maxFullPages: 1, envType: 'production' });
  const out = await runScan(scanId, { db, storage, vaultKey, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 8, maxFullPages: 1 } });
  expect(out.status).toBe('done');
  return (await db.select({ ruleId: schema.findings.ruleId, title: schema.findings.title, type: schema.findings.type, actual: schema.findings.actual }).from(schema.findings).where(eq(schema.findings.scanId, scanId))).filter((f) => f.ruleId === 'value-differs-across-pages');
}

describe('one item’s amount across pages (end to end)', () => {
  it('finds invoice 8’s two totals, behind the login, with no AI and no change to test', async () => {
    const found = await scan(true);
    expect(found).toHaveLength(1);
    expect(found[0]!.title).toBe('The same item shows a different amount on two pages: Invoice 8');
    expect(found[0]!.actual).toContain('120.00 SAR');
    expect(found[0]!.actual).toContain('135.00 SAR');
    // Without the AI's second look it asks a person first, rather than claim a bug.
    expect(found[0]!.type).toBe('needs-review');
  }, 300_000);

  it('stays quiet when every page agrees', async () => {
    expect(await scan(false)).toEqual([]);
  }, 300_000);
});

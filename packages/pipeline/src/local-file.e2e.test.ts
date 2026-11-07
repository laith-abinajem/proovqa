// A local file as a scan target (needs Postgres): only a real web page file, read where it really is.
import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb } from '@proov/db';
import { createStorage } from '@proov/storage';
import { describe, expect, it } from 'vitest';
import { createScan } from './project.js';
import { runScan } from './scan.js';
import { TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const storage = createStorage({ driver: 'fs', fsRoot: mkdtempSync(join(tmpdir(), 'proov-local-file-')), s3: { endpoint: 'http://unused', accessKey: '', secretKey: '', bucket: '' } });

describe('a local file to scan', () => {
  it('a link named like a page but pointing at another file is refused before anything is read', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'proov-link-'));
    writeFileSync(join(dir, 'secret.txt'), 'not a page');
    symlinkSync(join(dir, 'secret.txt'), join(dir, 'page.html'));
    const scanId = await createScan(db, join(dir, 'page.html'), { maxPages: 1, maxFullPages: 1, conditions: false });
    const out = await runScan(scanId, { db, storage, trustTargets: true, userAgent: 'ProovBot/0.1 (+https://proovqa.com/bot)', defaults: { maxPages: 1, maxFullPages: 1 } });
    expect(out).toMatchObject({ status: 'failed', error: expect.stringMatching(/is not a web page file on this machine/) });
  }, 60_000);
});

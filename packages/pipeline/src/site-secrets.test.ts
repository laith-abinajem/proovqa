import { seal, vaultKeyFrom } from '@proov/auth-kit';
import { createDb, schema } from '@proov/db';
import { describe, expect, it } from 'vitest';
import { saveTracker } from './issues.js';
import { getOrCreateProject } from './project.js';
import { rotateBypass, setApiToken, setBasicAuth } from './site-access.js';
import { siteSecrets } from './site-secrets.js';
import { TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const vk = vaultKeyFrom('unit-vault-key-0123456789abcdef0123');
const otherKey = vaultKeyFrom('other-vault-key-0123456789abcdef012');
const newProject = async () => (await getOrCreateProject(db, `https://secrets-${Math.random().toString(36).slice(2)}.test/`)).projectId;
const login = (projectId: string, role: string) => ({ projectId, role, loginUrl: 'https://x.test/login', username: 'qa@x.test' });

describe('siteSecrets', () => {
  it('opens every secret saved for the site, and no name or address', async () => {
    const projectId = await newProject();
    expect(await siteSecrets(db, vk, projectId)).toEqual([]);

    await db.insert(schema.siteLogins).values({
      ...login(projectId, 'admin'),
      secret: seal('Pass-word-1', vk, projectId),
      totp: seal(JSON.stringify({ secret: 'JBSWY3DPEHPK3PXP', algorithm: 'SHA1', digits: 6, period: 30 }), vk, projectId),
    });
    const session = {
      cookies: [
        { name: 'sid', value: 'a-long-session-cookie-value' },
        { name: 'lang', value: 'en' },
      ],
      origins: [
        {
          origin: 'https://x.test',
          localStorage: [
            { name: 'token', value: 'a-long-stored-token-value-1' },
            { name: 'theme', value: 'dark' },
          ],
        },
      ],
    };
    await db.insert(schema.siteLogins).values({ ...login(projectId, 'google'), kind: 'session', secret: seal(JSON.stringify(session), vk, projectId) });
    const bypass = await rotateBypass(db, vk, projectId);
    await setBasicAuth(db, vk, projectId, 'preview', 'pr3view-pass');
    await setApiToken(db, vk, projectId, 'api-token-value');
    await saveTracker(db, vk, projectId, 'github', 'GitHub · acme/shop', { kind: 'github', token: 'github-token-value', repo: 'acme/shop' });

    const secrets = await siteSecrets(db, vk, projectId);
    expect(new Set(secrets)).toEqual(new Set(['Pass-word-1', 'JBSWY3DPEHPK3PXP', 'a-long-session-cookie-value', 'a-long-stored-token-value-1', bypass.value, 'pr3view-pass', 'api-token-value', 'github-token-value']));
  });

  it('opens a Linear key, and leaves out an empty password (an email-only login)', async () => {
    const projectId = await newProject();
    await db.insert(schema.siteLogins).values({ ...login(projectId, 'mail'), secret: seal('', vk, projectId) });
    await saveTracker(db, vk, projectId, 'linear', 'Linear · ENG', { kind: 'linear', apiKey: 'linear-key-value', team: 'ENG' });
    expect(await siteSecrets(db, vk, projectId)).toEqual(['linear-key-value']);
  });

  it('gives only this site its own secrets', async () => {
    const mine = await newProject();
    const theirs = await newProject();
    await db.insert(schema.siteLogins).values({ ...login(theirs, 'admin'), secret: seal('Their-Pass-1', vk, theirs) });
    expect(await siteSecrets(db, vk, mine)).toEqual([]);
  });

  it('skips a secret sealed under another vault key and still returns the rest', async () => {
    const projectId = await newProject();
    await db.insert(schema.siteLogins).values({ ...login(projectId, 'old'), secret: seal('Old-Pass-1', otherKey, projectId) });
    await db.insert(schema.siteLogins).values({ ...login(projectId, 'new'), secret: seal('New-Pass-1', vk, projectId) });
    expect(await siteSecrets(db, vk, projectId)).toEqual(['New-Pass-1']);
  });
});

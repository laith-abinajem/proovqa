import { vaultKeyFrom } from '@proov/auth-kit';
import { createDb, schema } from '@proov/db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { getOrCreateProject } from './project.js';
import { apiTokenOf, BYPASS_HEADER, clearApiToken, clearBasicAuth, clearBypass, clearTestPhone, getSiteAccess, rotateBypass, setApiToken, setBasicAuth, setTestPhone, siteFetch, testPhoneOf, siteHeaders } from './site-access.js';
import { TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);
const vk = vaultKeyFrom('unit-vault-key-0123456789abcdef0123');
const newProject = async () => (await getOrCreateProject(db, `https://access-${Math.random().toString(36).slice(2)}.test/`)).projectId;

describe('site access settings', () => {
  it('seals an API token, never returns it in the summary, and sends it with no page', async () => {
    const projectId = await newProject();
    expect(await apiTokenOf(db, vk, projectId)).toBeNull();
    await setApiToken(db, vk, projectId, 'secret-api-token-value');
    const [row] = await db.select().from(schema.siteAccess).where(eq(schema.siteAccess.projectId, projectId));
    expect(JSON.stringify(row)).not.toContain('secret-api-token-value');
    expect(JSON.stringify(await getSiteAccess(db, vk, projectId))).not.toContain('secret-api-token-value');
    expect((await getSiteAccess(db, vk, projectId)).apiToken).toBe(true);
    expect(await apiTokenOf(db, vk, projectId)).toBe('secret-api-token-value');
    expect(await siteHeaders(db, vk, projectId)).toEqual({});
    await clearApiToken(db, projectId);
    expect(await apiTokenOf(db, vk, projectId)).toBeNull();
  });

  it('seals a test phone number and never returns it in the summary', async () => {
    const projectId = await newProject();
    expect(await testPhoneOf(db, vk, projectId)).toBeNull();
    await setTestPhone(db, vk, projectId, '0500000000');
    const [row] = await db.select().from(schema.siteAccess).where(eq(schema.siteAccess.projectId, projectId));
    expect(JSON.stringify(row)).not.toContain('0500000000');
    expect(JSON.stringify(await getSiteAccess(db, vk, projectId))).not.toContain('0500000000');
    expect((await getSiteAccess(db, vk, projectId)).testPhone).toBe(true);
    expect(await testPhoneOf(db, vk, projectId)).toBe('0500000000');
    expect(await testPhoneOf(db, vaultKeyFrom('another-vault-key-0123456789abcdef'), projectId)).toBeNull();
    await clearTestPhone(db, projectId);
    expect(await testPhoneOf(db, vk, projectId)).toBeNull();
  });

  it('makes a bypass secret, seals both secrets, and builds the headers', async () => {
    const projectId = await newProject();
    expect(await siteHeaders(db, vk, projectId)).toEqual({});
    const bypass = await rotateBypass(db, vk, projectId);
    expect(bypass.header).toBe(BYPASS_HEADER);
    expect(bypass.value.length).toBeGreaterThanOrEqual(32);
    await setBasicAuth(db, vk, projectId, 'preview', 'pr3view-pass');

    const [row] = await db.select().from(schema.siteAccess).where(eq(schema.siteAccess.projectId, projectId));
    expect(JSON.stringify(row)).not.toContain(bypass.value);
    expect(JSON.stringify(row)).not.toContain('pr3view-pass');

    expect(await getSiteAccess(db, vk, projectId)).toEqual({ bypass, basicAuth: { username: 'preview' }, apiToken: false, testPhone: false, readable: true });
    expect(await siteHeaders(db, vk, projectId)).toEqual({ [BYPASS_HEADER]: bypass.value, authorization: `Basic ${Buffer.from('preview:pr3view-pass').toString('base64')}` });

    // A new secret replaces the old one; removing each leaves the other.
    const again = await rotateBypass(db, vk, projectId);
    expect(again.value).not.toBe(bypass.value);
    await clearBasicAuth(db, projectId);
    expect(Object.keys(await siteHeaders(db, vk, projectId))).toEqual([BYPASS_HEADER]);
    await clearBypass(db, projectId);
    expect(await siteHeaders(db, vk, projectId)).toEqual({});
  });

  it('says when the secrets were sealed with another vault key', async () => {
    const projectId = await newProject();
    await rotateBypass(db, vk, projectId);
    expect((await getSiteAccess(db, vaultKeyFrom('a-different-key-0123456789abcdef'), projectId)).readable).toBe(false);
  });
});

describe('siteFetch', () => {
  it('adds the headers to the site and its subdomains only', async () => {
    const seen: { url: string; headers: Headers }[] = [];
    const base = (async (input: string, init?: RequestInit) => {
      seen.push({ url: input, headers: new Headers(init?.headers) });
      return new Response('ok');
    }) as unknown as typeof fetch;
    const g = siteFetch({ [BYPASS_HEADER]: 's3cret', authorization: 'Basic x' }, 'https://www.shop.test/', base);
    await g('https://shop.test/robots.txt', { headers: { 'user-agent': 'ProovBot' } });
    await g('https://cdn.shop.test/app.js');
    await g('https://www.google-analytics.com/collect');
    await g('https://shop.test.evil.test/');
    expect(seen.map((s) => [s.url, s.headers.get(BYPASS_HEADER), s.headers.get('authorization'), s.headers.get('user-agent')])).toEqual([
      ['https://shop.test/robots.txt', 's3cret', 'Basic x', 'ProovBot'],
      ['https://cdn.shop.test/app.js', 's3cret', 'Basic x', null],
      ['https://www.google-analytics.com/collect', null, null, null],
      ['https://shop.test.evil.test/', null, null, null],
    ]);
    expect(siteFetch({}, 'https://shop.test', base)).toBe(base); // nothing to add: plain fetch
  });

  it('never sends them as plain text, nor to another site a redirect leads to', async () => {
    const seen: [string, string | null][] = [];
    const base = (async (input: string, init?: RequestInit) => {
      seen.push([input, new Headers(init?.headers).get(BYPASS_HEADER)]);
      if (input === 'https://shop.test/login') return new Response(null, { status: 302, headers: { location: 'https://sso.other.test/start' } });
      if (input === 'https://sso.other.test/start') return new Response(null, { status: 302, headers: { location: 'https://shop.test/back' } });
      return new Response('ok');
    }) as unknown as typeof fetch;
    const g = siteFetch({ [BYPASS_HEADER]: 's3cret' }, 'https://shop.test/', base);
    expect((await g('https://shop.test/login')).status).toBe(200);
    await g('http://shop.test/');
    expect(seen).toEqual([
      ['https://shop.test/login', 's3cret'],
      ['https://sso.other.test/start', null],
      ['https://shop.test/back', 's3cret'],
      ['http://shop.test/', null],
    ]);
  });
});

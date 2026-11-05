import { vaultKeyFrom } from '@proov/auth-kit';
import { createDb, schema } from '@proov/db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { connectedTracker, postTicketComment, saveTracker, trackerSiteFor, type CommentOnTicket } from './issues.js';
import { getOrCreateProject } from './project.js';
import { TEST_DB_URL } from './test-db.js';
import { RETEST_AFTER_MS, removeTicketTrigger, saveTicketTrigger, ticketTestOptions, ticketTestUnderway, ticketTriggerFor, ticketTriggerForHook, type TicketTriggerSetting } from './ticket-triggers.js';

const db = createDb(TEST_DB_URL);
const vk = vaultKeyFrom('unit-vault-key-0123456789abcdef0123');
const site = async (orgId?: string) => (await getOrCreateProject(db, `https://tickets-${Math.random().toString(36).slice(2)}.test/`, orgId)).projectId;
const org = async () => (await db.insert(schema.organizations).values({ name: 'Ticket org', plan: 'internal' }).returning({ id: schema.organizations.id }))[0]!.id;
const SETTING: TicketTriggerSetting = { enabled: true, status: null, label: 'ready-for-qa', testUrl: 'https://staging.shop.test/', envType: 'production', commentBack: true, pullRequests: false };

describe('a site’s automatic ticket tests', () => {
  it('saves the setting with its secret’s hash, keeps the hash on later saves, and removes it', async () => {
    const orgId = await org();
    const id = await site(orgId);
    await expect(saveTicketTrigger(db, id, SETTING)).rejects.toThrow(/webhook secret/);
    await saveTicketTrigger(db, id, SETTING, 'hash-1');
    expect(await ticketTriggerFor(db, id)).toEqual(SETTING);
    await saveTicketTrigger(db, id, { ...SETTING, label: 'qa' });
    expect(await ticketTriggerForHook(db, id)).toEqual({ ...SETTING, label: 'qa', secretHash: 'hash-1', orgId });
    await saveTicketTrigger(db, id, SETTING, 'hash-2');
    expect((await ticketTriggerForHook(db, id))!.secretHash).toBe('hash-2');
    await removeTicketTrigger(db, id);
    expect(await ticketTriggerFor(db, id)).toBeNull();
  });

  it('a ticket waiting, running or tested in the last minutes is underway; another ticket, site or organization is not', async () => {
    const orgId = await org();
    const id = await site(orgId);
    const other = await site(orgId);
    const now = new Date();
    const scan = async (key: string, trackerProjectId: string, status: 'queued' | 'done', createdAt: Date) =>
      db.insert(schema.scans).values({ projectId: id, type: 'audit', status, target: 'https://staging.shop.test/', options: ticketTestOptions(SETTING, trackerProjectId, key) as Record<string, unknown>, createdAt });
    expect(await ticketTestUnderway(db, orgId, id, '#45', now)).toBe(false);
    await scan('#45', id, 'queued', new Date(now.getTime() - 3 * 3600_000));
    expect(await ticketTestUnderway(db, orgId, id, '#45', now)).toBe(true);
    expect(await ticketTestUnderway(db, orgId, id, '#4', now)).toBe(false);
    expect(await ticketTestUnderway(db, orgId, other, '#45', now)).toBe(false);
    expect(await ticketTestUnderway(db, await org(), id, '#45', now)).toBe(false);
    await scan('#46', id, 'done', new Date(now.getTime() - RETEST_AFTER_MS / 2));
    expect(await ticketTestUnderway(db, orgId, id, '#46', now)).toBe(true);
    await scan('#47', id, 'done', new Date(now.getTime() - RETEST_AFTER_MS * 2));
    expect(await ticketTestUnderway(db, orgId, id, '#47', now)).toBe(false);
  });

  it('the test it starts reads the ticket from the site’s tracker, and posts back only when asked', () => {
    expect(ticketTestOptions(SETTING, 'p1', 'WEB-3')).toEqual({ change: { refTexts: ['WEB-3'], trackerProjectId: 'p1', reportTo: 'WEB-3' } });
    expect(ticketTestOptions({ ...SETTING, commentBack: false, envType: 'test' }, 'p1', 'WEB-3')).toEqual({ change: { refTexts: ['WEB-3'], trackerProjectId: 'p1' }, envType: 'test' });
  });
});

describe('the ticket of a change, in the right tracker', () => {
  it('a named site’s tracker is used only when that site is in the same organization', async () => {
    const a = await org();
    const b = await org();
    const tested = await site(a);
    const sameOrg = await site(a);
    const otherOrg = await site(b);
    expect(await trackerSiteFor(db, tested, undefined)).toBe(tested);
    expect(await trackerSiteFor(db, tested, sameOrg)).toBe(sameOrg);
    expect(await trackerSiteFor(db, tested, otherOrg)).toBe(tested);
    expect(await trackerSiteFor(db, tested, '00000000-0000-4000-8000-000000000000')).toBe(tested);
  });

  it('posts the result with the unsealed setting, and says what happened', async () => {
    const id = await site();
    const posted: { config: unknown; key: string; markdown: string }[] = [];
    const post: CommentOnTicket = async (config, key, markdown) => void posted.push({ config, key, markdown });
    expect(await postTicketComment(db, vk, id, '#45', 'result', post)).toBe('The result was not posted on #45: the issue tracker is no longer connected.');
    await saveTracker(db, vk, id, 'github', 'GitHub · acme/shop', { kind: 'github', token: 'secret-token-value', repo: 'acme/shop' });
    expect(await connectedTracker(db, vk, id)).toEqual({ kind: 'github', label: 'GitHub · acme/shop', config: { kind: 'github', token: 'secret-token-value', repo: 'acme/shop' } });
    expect(await postTicketComment(db, vk, id, '#45', 'result', post)).toBe('The result was posted on #45 in GitHub · acme/shop.');
    expect(posted).toEqual([{ config: { kind: 'github', token: 'secret-token-value', repo: 'acme/shop' }, key: '#45', markdown: 'result' }]);
    const failing: CommentOnTicket = async () => {
      throw new Error('GitHub answered 404\nmore detail');
    };
    expect(await postTicketComment(db, vk, id, '#45', 'result', failing)).toBe('The result could not be posted on #45: GitHub answered 404');
    await db.delete(schema.issueTrackers).where(eq(schema.issueTrackers.projectId, id));
  });
});

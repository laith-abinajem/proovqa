import { describe, expect, it } from 'vitest';
import { fromTracker, ticketEvent, triggers } from './events.js';

describe('reading a tracker webhook', () => {
  it('Jira: a status change, a label added, a ticket created already in the status', () => {
    const moved = ticketEvent('jira', {}, { webhookEvent: 'jira:issue_updated', issue: { key: 'WEB-12' }, changelog: { items: [{ field: 'status', fromString: 'In Progress', toString: 'Ready for QA' }] } });
    expect(moved).toEqual({ key: 'WEB-12', movedTo: 'Ready for QA', labelsAdded: [], scope: 'WEB' });
    const labelled = ticketEvent('jira', {}, { webhookEvent: 'jira:issue_updated', issue: { key: 'WEB-13' }, changelog: { items: [{ field: 'labels', fromString: 'ui', toString: 'ui proov-test' }] } });
    expect(labelled).toEqual({ key: 'WEB-13', labelsAdded: ['proov-test'], scope: 'WEB' });
    const created = ticketEvent('jira', {}, { webhookEvent: 'jira:issue_created', issue: { key: 'WEB-14', fields: { status: { name: 'Ready for QA' } } } });
    expect(created).toEqual({ key: 'WEB-14', movedTo: 'Ready for QA', labelsAdded: [], scope: 'WEB' });
    expect(ticketEvent('jira', {}, { webhookEvent: 'comment_created' })).toBeNull();
    // A key that is not a key (it would go into the tracker's API address) is no ticket at all.
    expect(ticketEvent('jira', {}, { issue: { key: '../../myself' }, changelog: { items: [{ field: 'status', toString: 'Ready for QA' }] } })).toBeNull();
    expect(ticketEvent('github', { 'x-github-event': 'issues' }, { action: 'labeled', label: { name: 'qa' }, issue: { number: '1/../../user' } })).toBeNull();
    expect(ticketEvent('gitlab', {}, { object_kind: 'issue', object_attributes: { iid: '7?x=1' } })).toBeNull();
    expect(ticketEvent('linear', {}, { type: 'Issue', data: { identifier: 'ENG-5 OR 1' } })).toBeNull();
  });

  it('GitHub: an issue labeled; other events are not tickets', () => {
    expect(ticketEvent('github', { 'x-github-event': 'issues' }, { action: 'labeled', label: { name: 'ready-for-qa' }, issue: { number: 45 }, repository: { full_name: 'acme/shop' } })).toEqual({ key: '#45', labelsAdded: ['ready-for-qa'], scope: 'acme/shop' });
    expect(ticketEvent('github', { 'x-github-event': 'issues' }, { action: 'edited', issue: { number: 45 } })).toEqual({ key: '#45', labelsAdded: [], scope: '' });
    expect(ticketEvent('github', { 'x-github-event': 'push' }, { ref: 'main' })).toBeNull();
  });

  it('GitLab: labels added in this change; Linear: a state change and labels', () => {
    const gl = ticketEvent('gitlab', {}, { object_kind: 'issue', object_attributes: { iid: 7 }, project: { id: 99, path_with_namespace: 'acme/shop' }, changes: { labels: { previous: [{ title: 'bug' }], current: [{ title: 'bug' }, { title: 'ready-for-qa' }] } } });
    expect(gl).toEqual({ key: '#7', labelsAdded: ['ready-for-qa'], scope: 'acme/shop 99' });
    const ln = ticketEvent('linear', {}, { type: 'Issue', action: 'update', data: { identifier: 'ENG-5', state: { name: 'In QA' }, labels: [] }, updatedFrom: { stateId: 'abc' } });
    expect(ln).toEqual({ key: 'ENG-5', movedTo: 'In QA', labelsAdded: [], scope: 'ENG' });
    const lnTitle = ticketEvent('linear', {}, { type: 'Issue', action: 'update', data: { identifier: 'ENG-5', state: { name: 'In QA' } }, updatedFrom: { title: 'old' } });
    expect(lnTitle).toEqual({ key: 'ENG-5', labelsAdded: [], scope: 'ENG' });
    expect(ticketEvent('linear', {}, { type: 'Comment', data: {} })).toBeNull();
  });

  it('triggers on the team’s status or label, without case', () => {
    expect(triggers({ key: 'WEB-1', movedTo: 'ready for qa', labelsAdded: [], scope: 'WEB' }, { status: 'Ready for QA' })).toBe(true);
    expect(triggers({ key: 'WEB-1', movedTo: 'Done', labelsAdded: [], scope: 'WEB' }, { status: 'Ready for QA' })).toBe(false);
    expect(triggers({ key: '#4', labelsAdded: ['Ready-For-QA'], scope: '' }, { label: 'ready-for-qa' })).toBe(true);
    expect(triggers({ key: '#4', labelsAdded: ['bug'], scope: '' }, { label: 'ready-for-qa', status: null })).toBe(false);
    expect(triggers({ key: '#4', labelsAdded: [], scope: '' }, {})).toBe(false);
  });

  it('takes only tickets from the connected repository, project or team', () => {
    const e = (scope: string) => ({ key: '#1', labelsAdded: [], scope });
    expect(fromTracker(e('Acme/Shop'), { kind: 'github', token: 't', repo: 'acme/shop' })).toBe(true);
    expect(fromTracker(e('acme/other'), { kind: 'github', token: 't', repo: 'acme/shop' })).toBe(false);
    expect(fromTracker(e(''), { kind: 'github', token: 't', repo: 'acme/shop' })).toBe(false);
    expect(fromTracker(e('acme/shop 99'), { kind: 'gitlab', host: 'https://gitlab.com', token: 't', project: '99' })).toBe(true);
    expect(fromTracker(e('acme/shop 99'), { kind: 'gitlab', host: 'https://gitlab.com', token: 't', project: 'acme/shop' })).toBe(true);
    expect(fromTracker(e('acme/other 98'), { kind: 'gitlab', host: 'https://gitlab.com', token: 't', project: 'acme/shop' })).toBe(false);
    expect(fromTracker(e('WEB'), { kind: 'jira', site: 'https://x.atlassian.net', email: 'a@b.c', token: 't', project: 'WEB' })).toBe(true);
    expect(fromTracker(e('OPS'), { kind: 'jira', site: 'https://x.atlassian.net', email: 'a@b.c', token: 't', project: 'WEB' })).toBe(false);
    expect(fromTracker(e('ENG'), { kind: 'linear', apiKey: 'k', team: 'ENG' })).toBe(true);
  });
});

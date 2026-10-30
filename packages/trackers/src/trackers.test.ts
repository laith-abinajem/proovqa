import { describe, expect, it } from 'vitest';
import { checkTracker, createIssue, issueFoundAgain, toJiraDoc, trackerLabel, trackerProblem, type TrackerConfig } from './index.js';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** A fake tracker API: records each request and answers with the given (status, body, headers) in turn. */
function fake(...answers: [number, unknown, Record<string, string>?][]) {
  const calls: Call[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const [status, body, headers] = answers.shift() ?? [500, { message: 'no answer scripted' }];
    return new Response(JSON.stringify(body), { status, ...(headers ? { headers } : {}) });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const issue = { title: 'Checkout button does nothing', body: '## Checkout button does nothing\n\n**Page:** https://shop.test/cart\n\n```\nNo DOM change\n```', labels: ['proov', 'S2'] };
const gh: TrackerConfig = { kind: 'github', token: 'github_pat_0123456789abcdefghij', repo: 'acme/shop' };
const jr: TrackerConfig = { kind: 'jira', site: 'https://acme.atlassian.net', email: 'qa@acme.test', token: 'ATATT3xFfGF0abc', project: 'WEB' };
const ln: TrackerConfig = { kind: 'linear', apiKey: 'lin_api_0123456789abcdefghij', team: 'eng' };

const SEEN = new Date('2026-10-30T10:00:00Z');

describe('GitHub', () => {
  it('creates an issue through the REST API', async () => {
    const { f, calls } = fake([201, { number: 12, html_url: 'https://github.com/acme/shop/issues/12' }]);
    expect(await createIssue(gh, issue, f)).toEqual({ key: '#12', url: 'https://github.com/acme/shop/issues/12' });
    expect(calls[0]).toMatchObject({
      url: 'https://api.github.com/repos/acme/shop/issues',
      method: 'POST',
      headers: { authorization: 'Bearer github_pat_0123456789abcdefghij', accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
      body: { title: issue.title, body: issue.body, labels: ['proov', 'S2'] },
    });
  });

  it('says what is wrong in plain words', async () => {
    expect(await checkTracker(gh, fake([401, { message: 'Bad credentials' }]).f)).toEqual({ ok: false, message: 'GitHub refused the token — check it has not expired' });
    expect(await checkTracker(gh, fake([200, { has_issues: false }]).f)).toEqual({ ok: false, message: 'Issues are turned off for this repository' });
    expect(await checkTracker(gh, fake([200, { has_issues: true }]).f)).toEqual({ ok: true });
    await expect(createIssue(gh, issue, fake([404, {}]).f)).rejects.toThrow('GitHub could not find it');
  });
});

describe('Jira', () => {
  it('creates a Bug with the description in Jira’s document format', async () => {
    const { f, calls } = fake([201, { id: '10001', key: 'WEB-34' }]);
    expect(await createIssue(jr, issue, f)).toEqual({ key: 'WEB-34', url: 'https://acme.atlassian.net/browse/WEB-34' });
    const c = calls[0]!;
    expect(c.url).toBe('https://acme.atlassian.net/rest/api/3/issue');
    expect(c.headers['authorization']).toBe(`Basic ${Buffer.from('qa@acme.test:ATATT3xFfGF0abc').toString('base64')}`);
    expect(c.body).toMatchObject({ fields: { project: { key: 'WEB' }, summary: issue.title, issuetype: { name: 'Bug' }, labels: ['proov', 'S2'] } });
  });

  it('turns Markdown into paragraphs and code blocks', () => {
    expect(toJiraDoc(issue.body)).toEqual({
      type: 'doc',
      version: 1,
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Checkout button does nothing' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Page: https://shop.test/cart' }] },
        { type: 'codeBlock', content: [{ type: 'text', text: 'No DOM change' }] },
      ],
    });
  });
});

describe('Linear', () => {
  it('finds the team by its key, then creates the issue through GraphQL', async () => {
    const { f, calls } = fake([200, { data: { teams: { nodes: [{ id: 'team-uuid' }] } } }], [200, { data: { issueCreate: { success: true, issue: { identifier: 'ENG-56', url: 'https://linear.app/acme/issue/ENG-56' } } } }]);
    expect(await createIssue(ln, issue, f)).toEqual({ key: 'ENG-56', url: 'https://linear.app/acme/issue/ENG-56' });
    expect(calls[0]).toMatchObject({ url: 'https://api.linear.app/graphql', headers: { authorization: 'lin_api_0123456789abcdefghij' }, body: { variables: { key: 'ENG' } } });
    expect(calls[1]!.body).toMatchObject({ variables: { input: { teamId: 'team-uuid', title: issue.title, description: issue.body } } });
  });

  it('reports a missing team and GraphQL errors', async () => {
    expect(await checkTracker(ln, fake([200, { data: { teams: { nodes: [] } } }]).f)).toEqual({ ok: false, message: 'Linear could not find a team with the key ENG' });
    await expect(createIssue(ln, issue, fake([200, { errors: [{ message: 'Authentication required' }] }]).f)).rejects.toThrow('Linear: Authentication required');
  });
});

describe('settings checks', () => {
  it('explains a wrong setting before anything is sent', () => {
    expect(trackerProblem({ ...gh, repo: 'just-a-name' } as TrackerConfig)).toMatch(/owner\/name/);
    expect(trackerProblem({ ...jr, site: 'http://acme.atlassian.net' } as TrackerConfig)).toMatch(/https/);
    expect(trackerProblem({ ...jr, project: 'web' } as TrackerConfig)).toMatch(/capital/);
    expect(trackerProblem(gh)).toBeNull();
    expect(trackerLabel(jr)).toBe('Jira · WEB on acme.atlassian.net');
  });
});

describe('rate limits are not permission problems', () => {
  it('a 403 with no requests left, a retry-after or a 429 says to wait, with how long', async () => {
    const soon = String(Math.floor(Date.now() / 1000) + 170);
    await expect(createIssue(gh, issue, fake([403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': soon }]).f)).rejects.toThrow(
      'GitHub is limiting how fast requests can be made — try again in 3 minute(s)',
    );
    await expect(createIssue(gh, issue, fake([403, { message: 'You have exceeded a secondary rate limit' }, { 'retry-after': '60' }]).f)).rejects.toThrow('try again in 1 minute(s)');
    await expect(createIssue(gh, issue, fake([429, {}]).f)).rejects.toThrow('GitHub is limiting how fast requests can be made');
    // A plain 403 is still a permission problem.
    await expect(createIssue(gh, issue, fake([403, { message: 'Resource not accessible' }]).f)).rejects.toThrow('give it permission to create issues');
  });
});

describe('a problem found again whose issue the team closed', () => {
  it('GitHub: an open issue is left alone; a closed one is reopened, with a comment saying why', async () => {
    expect(await issueFoundAgain(gh, '#12', 'found again', SEEN, fake([200, { state: 'open' }]).f)).toBe('open');
    const { f, calls } = fake([200, { state: 'closed' }], [200, { state: 'open' }], [201, { id: 1 }]);
    expect(await issueFoundAgain(gh, '#12', 'Proov found this again', SEEN, f)).toBe('reopened');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET https://api.github.com/repos/acme/shop/issues/12',
      'PATCH https://api.github.com/repos/acme/shop/issues/12',
      'POST https://api.github.com/repos/acme/shop/issues/12/comments',
    ]);
    expect(calls[1]!.body).toEqual({ state: 'open', state_reason: 'reopened' });
    expect(calls[2]!.body).toEqual({ body: 'Proov found this again' });
  });

  it('Jira and Linear: a done issue gets a comment (reopening follows the team’s workflow)', async () => {
    expect(await issueFoundAgain(jr, 'WEB-7', 'x', SEEN, fake([200, { fields: { status: { statusCategory: { key: 'indeterminate' } } } }]).f)).toBe('open');
    const j = fake([200, { fields: { status: { statusCategory: { key: 'done' } } } }], [201, { id: '1' }]);
    expect(await issueFoundAgain(jr, 'WEB-7', 'Proov found this again', SEEN, j.f)).toBe('commented');
    expect(j.calls[1]).toMatchObject({ method: 'POST', url: 'https://acme.atlassian.net/rest/api/3/issue/WEB-7/comment', body: { body: { type: 'doc' } } });
    const l = fake([200, { data: { issue: { id: 'uuid-1', state: { type: 'completed' } } } }], [200, { data: { commentCreate: { success: true } } }]);
    expect(await issueFoundAgain(ln, 'ENG-4', 'Proov found this again', SEEN, l.f)).toBe('commented');
    expect(l.calls[1]!.body).toMatchObject({ variables: { input: { issueId: 'uuid-1', body: 'Proov found this again' } } });
    expect(await issueFoundAgain(ln, 'ENG-4', 'x', SEEN, fake([200, { data: { issue: { id: 'uuid-1', state: { type: 'started' } } } }]).f)).toBe('open');
  });

  it('an issue the team closed after the scan that found it is left closed: that scan saw it before the fix', async () => {
    const later = '2026-10-30T12:00:00Z';
    const g = fake([200, { state: 'closed', closed_at: later }]);
    expect(await issueFoundAgain(gh, '#12', 'x', SEEN, g.f)).toBe('closed-after');
    expect(g.calls).toHaveLength(1); // only read, nothing changed
    expect(await issueFoundAgain(jr, 'WEB-7', 'x', SEEN, fake([200, { fields: { status: { statusCategory: { key: 'done' } }, resolutiondate: later } }]).f)).toBe('closed-after');
    expect(await issueFoundAgain(ln, 'ENG-4', 'x', SEEN, fake([200, { data: { issue: { id: 'uuid-1', state: { type: 'completed' }, completedAt: later } } }]).f)).toBe('closed-after');
  });

  it('Jira gets the issue text without the backslashes that keep site text inert in Markdown', () => {
    expect(JSON.stringify(toJiraDoc('Look at: \\*\\*bold\\*\\* \\<b\\>'))).toContain('Look at: **bold** <b>');
  });
});

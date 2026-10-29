import { describe, expect, it } from 'vitest';
import { checkTracker, createIssue, toJiraDoc, trackerLabel, trackerProblem, type TrackerConfig } from './index.js';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** A fake tracker API: records each request and answers with the given (status, body) in turn. */
function fake(...answers: [number, unknown][]) {
  const calls: Call[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const [status, body] = answers.shift() ?? [500, { message: 'no answer scripted' }];
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const issue = { title: 'Checkout button does nothing', body: '## Checkout button does nothing\n\n**Page:** https://shop.test/cart\n\n```\nNo DOM change\n```', labels: ['proov', 'S2'] };
const gh: TrackerConfig = { kind: 'github', token: 'github_pat_0123456789abcdefghij', repo: 'acme/shop' };
const jr: TrackerConfig = { kind: 'jira', site: 'https://acme.atlassian.net', email: 'qa@acme.test', token: 'ATATT3xFfGF0abc', project: 'WEB' };
const ln: TrackerConfig = { kind: 'linear', apiKey: 'lin_api_0123456789abcdefghij', team: 'eng' };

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

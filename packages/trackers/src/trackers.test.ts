import { describe, expect, it } from 'vitest';
import { checkTracker, commentOnIssue, commentOnIssueChecked, createIssue, findTicket, fromJiraDoc, issueFoundAgain, readIssue, ticketKey, ticketRefs, toJiraDoc, trackerLabel, trackerProblem, type TrackerConfig } from './index.js';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  redirect?: RequestInit['redirect'];
}

/** A fake tracker API: records each request and answers with the given (status, body, headers) in turn. */
function fake(...answers: [number, unknown, Record<string, string>?][]) {
  const calls: Call[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: init?.body ? JSON.parse(String(init.body)) : undefined, ...(init?.redirect ? { redirect: init.redirect } : {}) });
    const [status, body, headers] = answers.shift() ?? [500, { message: 'no answer scripted' }];
    return new Response(JSON.stringify(body), { status, ...(headers ? { headers } : {}) });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const issue = { title: 'Checkout button does nothing', body: '## Checkout button does nothing\n\n**Page:** https://shop.test/cart\n\n```\nNo DOM change\n```', labels: ['proov', 'S2'] };
const gh: TrackerConfig = { kind: 'github', token: 'github_pat_0123456789abcdefghij', repo: 'acme/shop' };
const jr: TrackerConfig = { kind: 'jira', site: 'https://acme.atlassian.net', email: 'qa@acme.test', token: 'ATATT3xFfGF0abc', project: 'WEB' };
const gl: TrackerConfig = { kind: 'gitlab', host: 'https://gitlab.com', project: 'acme/web/shop', token: 'glpat-0123456789abcdefghij' };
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

describe('GitLab', () => {
  it('creates an issue in the project (subgroups included), never following a redirect', async () => {
    const { f, calls } = fake([201, { iid: 7, web_url: 'https://gitlab.com/acme/web/shop/-/issues/7' }]);
    expect(await createIssue(gl, issue, f)).toEqual({ key: '#7', url: 'https://gitlab.com/acme/web/shop/-/issues/7' });
    expect(calls[0]).toMatchObject({
      url: 'https://gitlab.com/api/v4/projects/acme%2Fweb%2Fshop/issues',
      method: 'POST',
      headers: { 'private-token': 'glpat-0123456789abcdefghij' },
      body: { title: issue.title, description: issue.body, labels: 'proov,S2' },
      redirect: 'error',
    });
  });

  it('checks the project, and says when its issues are off', async () => {
    expect(await checkTracker(gl, fake([200, { issues_enabled: true }]).f)).toEqual({ ok: true });
    expect(await checkTracker(gl, fake([200, { issues_access_level: 'disabled' }]).f)).toEqual({ ok: false, message: 'Issues are turned off for this GitLab project' });
    expect(await checkTracker(gl, fake([401, {}]).f)).toEqual({ ok: false, message: 'GitLab refused the token — check it has not expired' });
    expect(await checkTracker(gl, fake([429, {}, { 'ratelimit-reset': String(Math.floor(Date.now() / 1000) + 120) }]).f)).toEqual({
      ok: false,
      message: 'GitLab is limiting how fast requests can be made — try again in 2 minute(s)',
    });
  });

  it('found again: a closed issue is reopened with a note; one closed after the scan, or still open, is left', async () => {
    const reopen = fake([200, { state: 'closed', closed_at: '2026-10-29T08:00:00Z' }], [200, { state: 'opened' }], [201, { id: 1 }]);
    expect(await issueFoundAgain(gl, '#7', 'Found again.', SEEN, reopen.f)).toBe('reopened');
    expect(reopen.calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET https://gitlab.com/api/v4/projects/acme%2Fweb%2Fshop/issues/7',
      'PUT https://gitlab.com/api/v4/projects/acme%2Fweb%2Fshop/issues/7',
      'POST https://gitlab.com/api/v4/projects/acme%2Fweb%2Fshop/issues/7/notes',
    ]);
    expect(reopen.calls[1]!.body).toEqual({ state_event: 'reopen' });
    expect(await issueFoundAgain(gl, '#7', 'x', SEEN, fake([200, { state: 'closed', closed_at: '2026-10-31T08:00:00Z' }]).f)).toBe('closed-after');
    expect(await issueFoundAgain(gl, '#7', 'x', SEEN, fake([200, { state: 'opened' }]).f)).toBe('open');
  });

  it('names gitlab.com plainly and a team’s own GitLab by its address; refuses what cannot work', () => {
    expect(trackerLabel(gl)).toBe('GitLab · acme/web/shop');
    expect(trackerLabel({ ...gl, host: 'https://git.acme.test' } as TrackerConfig)).toBe('GitLab · acme/web/shop on git.acme.test');
    expect(trackerProblem(gl)).toBeNull();
    expect(trackerProblem({ ...gl, host: 'http://git.acme.test' } as TrackerConfig)).toBe('the GitLab address must use https');
    expect(trackerProblem({ ...gl, host: 'https://gitlab.com/acme/shop' } as TrackerConfig)).toBe('give the GitLab address without a path — the project goes in its own field');
    expect(trackerProblem({ ...gl, project: 'shop' } as TrackerConfig)).toBe('the GitLab project must look like group/name');
    expect(trackerProblem({ ...gl, token: 'short' } as TrackerConfig)).toBe('paste the whole GitLab token');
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

  it('a key in another shape is refused before anything is sent', async () => {
    const { f, calls } = fake([200, {}]);
    await expect(commentOnIssue(gh, '1/../../user', 'x', f)).rejects.toThrow(/is not a ticket of GitHub · acme\/shop/);
    await expect(readIssue(jr, '../../myself', f)).rejects.toThrow(/is not a ticket/);
    await expect(issueFoundAgain(gl, '#7/notes', 'x', SEEN, f)).rejects.toThrow(/is not a ticket/);
    expect(calls).toHaveLength(0);
    expect([ticketKey('github', '45'), ticketKey('gitlab', '#7'), ticketKey('jira', 'web-12'), ticketKey('linear', 'ENG-5'), ticketKey('jira', '#3')]).toEqual(['#45', '#7', 'WEB-12', 'ENG-5', null]);
  });

  it('Jira gets a link the Markdown wrote as a link; one in site text stays text', () => {
    expect(toJiraDoc('See [Full report](https://proov.test/#/scan/1) now').content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'See ' }, { type: 'text', text: 'Full report', marks: [{ type: 'link', attrs: { href: 'https://proov.test/#/scan/1' } }] }, { type: 'text', text: ' now' }] },
    ]);
    expect(toJiraDoc('Click \\[here\\](https://evil.test/)').content).toEqual([{ type: 'paragraph', content: [{ type: 'text', text: 'Click [here](https://evil.test/)' }] }]);
    expect(toJiraDoc('[x](javascript:alert(1))').content).toEqual([{ type: 'paragraph', content: [{ type: 'text', text: '[x](javascript:alert(1))' }] }]);
  });
});

describe('reading a ticket, to test the change it asks for', () => {
  it('GitHub: title, body and comments, with the number as the key', async () => {
    const { f, calls } = fake(
      [200, { title: 'Export invoices as PDF', body: 'Users can export an invoice.\n\n- [ ] The PDF opens', html_url: 'https://github.com/acme/shop/issues/45', state: 'open', labels: [{ name: 'feature' }] }],
      [200, [{ body: 'Also for multi-page invoices.' }]],
    );
    const t = await readIssue(gh, '#45', f);
    expect(t).toMatchObject({ key: '#45', title: 'Export invoices as PDF', url: 'https://github.com/acme/shop/issues/45', labels: ['feature'], state: 'open' });
    expect(t.body).toContain('The PDF opens');
    expect(t.body).toContain('Comment: Also for multi-page invoices.');
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['GET', 'https://api.github.com/repos/acme/shop/issues/45'],
      ['GET', 'https://api.github.com/repos/acme/shop/issues/45/comments?per_page=8'],
    ]);
  });

  it('GitLab: skips system notes; Jira: reads its document format; Linear: by identifier', async () => {
    const gitlabT = await readIssue(
      gl,
      '7',
      fake([200, { title: 'Fix login', description: 'Login fails on Safari', web_url: 'https://gitlab.com/acme/web/shop/-/issues/7', state: 'opened', labels: ['bug'] }], [200, [{ body: 'changed the label', system: true }, { body: 'Repro on iPhone' }]]).f,
    );
    expect(gitlabT.body).toBe('Login fails on Safari\n\nComment: Repro on iPhone');

    const jiraDoc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Apply a code at checkout' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Total drops by 10%' }] }] }] },
      ],
    };
    const jiraT = await readIssue(jr, 'WEB-12', fake([200, { key: 'WEB-12', fields: { summary: 'Discount code', description: jiraDoc, status: { name: 'In Review' }, labels: [], comment: { comments: [] } } }]).f);
    expect(jiraT).toMatchObject({ key: 'WEB-12', title: 'Discount code', url: 'https://acme.atlassian.net/browse/WEB-12', state: 'In Review' });
    expect(jiraT.body).toBe('Apply a code at checkout\n- Total drops by 10%');

    const linearIssue = { identifier: 'ENG-5', title: 'Dark mode', description: 'Add a toggle', url: 'https://linear.app/acme/issue/ENG-5', state: { name: 'Todo' }, labels: { nodes: [] }, comments: { nodes: [] } };
    const linearT = await readIssue(ln, 'ENG-5', fake([200, { data: { issue: linearIssue } }]).f);
    expect(linearT).toMatchObject({ key: 'ENG-5', title: 'Dark mode', body: 'Add a toggle' });
  });

  it('a missing ticket says so in plain words', async () => {
    await expect(readIssue(gh, '#999', fake([404, { message: 'Not Found' }]).f)).rejects.toThrow(/GitHub could not find it/);
  });

  it('Jira: acceptance criteria kept in custom fields are read with the description, other fields are not', async () => {
    const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    const { f, calls } = fake([
      200,
      {
        key: 'WEB-30',
        names: { summary: 'Summary', customfield_10050: 'Acceptance Criteria', customfield_10060: 'How to test', customfield_10070: 'Story points' },
        fields: {
          summary: 'Export invoices',
          description: { type: 'doc', content: [para('Users can export an invoice as a PDF.')] },
          customfield_10050: { type: 'doc', content: [para('The export button is on the invoice page'), para('The page says Exported')] },
          customfield_10060: ['Open an invoice', { value: 'Press Export PDF' }],
          customfield_10070: 5,
          status: { name: 'Ready for QA' },
          labels: [],
          comment: { comments: [] },
        },
      },
    ]);
    const t = await readIssue(jr, 'WEB-30', f);
    expect(calls[0]!.url).toBe('https://acme.atlassian.net/rest/api/3/issue/WEB-30?fields=*all&expand=names');
    expect(t.body).toBe(
      'Users can export an invoice as a PDF.\n\nAcceptance Criteria:\nThe export button is on the invoice page\nThe page says Exported\n\nHow to test:\n- Open an invoice\n- Press Export PDF',
    );
  });

  it('fromJiraDoc keeps one line per block and marks list items', () => {
    expect(fromJiraDoc(null)).toBe('');
    const doc = { type: 'doc', content: [{ type: 'heading', content: [{ type: 'text', text: 'Steps' }] }, { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Open cart' }] }] }] }] };
    expect(fromJiraDoc(doc)).toBe('Steps\n- Open cart');
  });
});

describe('posting a result on a ticket', () => {
  const MARKED = '<!-- proov:change-test -->\nNew result';

  it('replaces Proov\'s own last result on GitHub, and leaves anyone else\'s words alone', async () => {
    const g = fake([200, { login: 'proov-bot' }], [200, [{ id: 5, body: '<!-- proov:change-test -->\nold', user: { login: 'proov-bot' } }, { id: 6, body: 'a person', user: { login: 'proov-bot' } }, { id: 7, body: '<!-- proov:change-test -->\nforged', user: { login: 'someone' } }]], [200, {}]);
    await commentOnIssue(gh, '#45', MARKED, g.f);
    expect(g.calls[1]!.url).toBe('https://api.github.com/repos/acme/shop/issues/45/comments?per_page=100&page=1');
    expect(g.calls[2]).toMatchObject({ url: 'https://api.github.com/repos/acme/shop/issues/comments/5', method: 'PATCH', body: { body: MARKED } });
  });

  it('reads every comment, so an old result is not edited while a newer one stays', async () => {
    const mine = (id: number) => ({ id, body: '<!-- proov:change-test -->\nold', user: { login: 'proov-bot' } });
    const full = (at: number) => Array.from({ length: 100 }, (_, i) => ({ id: at + i, body: 'a person', user: { login: 'someone' } }));
    const g = fake([200, { login: 'proov-bot' }], [200, [mine(1), ...full(2).slice(1)]], [200, [mine(500)]], [200, {}]);
    await commentOnIssue(gh, '#45', MARKED, g.f);
    expect(g.calls[2]!.url).toContain('page=2');
    expect(g.calls[3]).toMatchObject({ url: 'https://api.github.com/repos/acme/shop/issues/comments/500', method: 'PATCH' });
    // More than Proov reads: the newest may be further on, so a new one goes up.
    const pages = Array.from({ length: 10 }, (): [number, unknown] => [200, [mine(1), ...full(2).slice(1)]]);
    const many = fake([200, { login: 'proov-bot' }], ...pages, [201, {}]);
    await commentOnIssue(gh, '#45', MARKED, many.f);
    expect(many.calls.at(-1)).toMatchObject({ url: 'https://api.github.com/repos/acme/shop/issues/45/comments', method: 'POST' });
  });

  it('adds one when it has none yet, or cannot tell, as losing a result is worse', async () => {
    const none = fake([200, { login: 'proov-bot' }], [200, []], [201, {}]);
    await commentOnIssue(gh, '#45', MARKED, none.f);
    expect(none.calls[2]).toMatchObject({ url: 'https://api.github.com/repos/acme/shop/issues/45/comments', method: 'POST' });
    const failing = fake([500, { message: 'down' }], [201, {}]);
    await commentOnIssue(gh, '#45', MARKED, failing.f);
    expect(failing.calls[1]).toMatchObject({ url: 'https://api.github.com/repos/acme/shop/issues/45/comments', method: 'POST' });
  });

  it('replaces it on GitLab too; Jira and Linear only add, without the mark', async () => {
    const l = fake([200, { username: 'proov-bot' }], [200, [{ id: 9, body: '<!-- proov:change-test -->\nold', author: { username: 'proov-bot' } }]], [200, {}]);
    await commentOnIssue(gl, '#7', MARKED, l.f);
    expect(l.calls[0]!.url).toBe('https://gitlab.com/api/v4/user');
    expect(l.calls[2]).toMatchObject({ url: 'https://gitlab.com/api/v4/projects/acme%2Fweb%2Fshop/issues/7/notes/9', method: 'PUT', body: { body: MARKED } });
    const j = fake([201, {}]);
    await commentOnIssue(jr, 'WEB-12', MARKED, j.f);
    expect(JSON.stringify(j.calls[0]!.body)).not.toContain('proov:change-test');
    const n = fake([200, { data: { issue: { id: 'abc' } } }], [200, { data: { commentCreate: { success: true } } }]);
    await commentOnIssue(ln, 'ENG-5', MARKED, n.f);
    expect(JSON.stringify(n.calls[1]!.body)).not.toContain('proov:change-test');
  });

  it('GitHub and GitLab take Markdown, Jira its document format, Linear by the issue id', async () => {
    const g = fake([201, {}]);
    await commentOnIssue(gh, '#45', '**Proov** tested this', g.f);
    expect(g.calls[0]).toMatchObject({ url: 'https://api.github.com/repos/acme/shop/issues/45/comments', method: 'POST', body: { body: '**Proov** tested this' } });
    const l = fake([201, {}]);
    await commentOnIssue(gl, '#7', 'ok', l.f);
    expect(l.calls[0]).toMatchObject({ url: 'https://gitlab.com/api/v4/projects/acme%2Fweb%2Fshop/issues/7/notes', method: 'POST' });
    const j = fake([201, {}]);
    await commentOnIssue(jr, 'WEB-12', 'Proov tested this', j.f);
    expect(j.calls[0]).toMatchObject({ url: 'https://acme.atlassian.net/rest/api/3/issue/WEB-12/comment', method: 'POST', body: { body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Proov tested this' }] }] } } });
    const n = fake([200, { data: { issue: { id: 'uuid-5' } } }], [200, { data: { commentCreate: { success: true } } }]);
    await commentOnIssue(ln, 'ENG-5', 'ok', n.f);
    expect((n.calls[1]!.body as { variables: unknown }).variables).toEqual({ input: { issueId: 'uuid-5', body: 'ok' } });
  });

  it('the checked form refuses a private address before sending anything', async () => {
    const g = fake();
    await expect(commentOnIssueChecked({ ...gl, host: 'https://10.0.0.8' } as TrackerConfig, '#7', 'x', { f: g.f })).rejects.toThrow(/private network/);
    expect(g.calls).toEqual([]);
  });
});

describe('reading a GitHub pull request as a ticket', () => {
  const t = { kind: 'github' as const, token: 'x'.repeat(30), repo: 'acme/shop' };

  it('brings its changed files and patches, and leaves Proov\'s own past result out', async () => {
    const { f, calls } = fake(
      [200, { title: 'Add a filter', body: 'It filters.', html_url: 'https://github.com/acme/shop/pull/7', state: 'open', labels: [], pull_request: { url: 'x' } }],
      [200, [{ body: '**Proov tested this change:** 1 of 2 check(s) work.' }, { body: 'Looks good to me.' }]],
      [200, [{ filename: 'src/a.ts', status: 'modified', additions: 2, deletions: 1, patch: '@@ -1 +1 @@\n-a\n+b' }, { filename: 'old.ts', status: 'removed', additions: 0, deletions: 9 }]],
    );
    const ticket = await readIssue(t, '#7', f);
    expect(calls.at(-1)!.url).toContain('/pulls/7/files?per_page=100');
    expect(ticket.files).toEqual([
      { path: 'src/a.ts', status: 'modified', additions: 2, deletions: 1, patch: '@@ -1 +1 @@\n-a\n+b' },
      { path: 'old.ts', status: 'deleted', additions: 0, deletions: 9 },
    ]);
    expect(ticket.body).toContain('Looks good to me.');
    expect(ticket.body).not.toContain('Proov tested this change');
  });

  it('an issue has no files, and asks for none', async () => {
    const { f, calls } = fake([200, { title: 'A bug', body: 'x', html_url: 'u', state: 'open', labels: [] }], [200, []]);
    expect((await readIssue(t, '#8', f)).files).toBeUndefined();
    expect(calls).toHaveLength(2);
  });
});

describe('finding the ticket a change names', () => {
  it('GitHub and GitLab: hash numbers and number-led branch names', () => {
    expect(ticketRefs(gh, ['45-export-invoices', 'Export invoices (fixes #45, see #46)', 'merged #45'])).toEqual(['#45', '#46']);
    expect(ticketRefs(gl, ['feature/12-login-fix'])).toEqual(['#12']);
    expect(ticketRefs(gh, ['release 2026', 'v1.2.3'])).toEqual([]);
  });

  it("Jira and Linear: only the tracker's own key, never standards like UTF-8", () => {
    expect(ticketRefs(jr, ['feature/WEB-123-discounts', 'web-124: copy', 'Use UTF-8 and OPS-9'])).toEqual(['WEB-123', 'WEB-124']);
    expect(ticketRefs(ln, ['ENG-5 dark mode', 'eng-6'])).toEqual(['ENG-5', 'ENG-6']);
  });

  it('a pasted issue link works too', () => {
    expect(ticketRefs(gh, ['https://github.com/acme/shop/issues/45'])).toEqual(['#45']);
    expect(ticketRefs(gl, ['https://gitlab.com/acme/web/shop/-/issues/7'])).toEqual(['#7']);
    expect(ticketRefs(jr, ['https://acme.atlassian.net/browse/WEB-12'])).toEqual(['WEB-12']);
  });

  it('findTicket reads the first named ticket, says when a named one cannot be read, null when none is named', async () => {
    const ok = fake([200, { title: 'Export', body: 'x', html_url: 'u', state: 'open', labels: [] }], [200, []]);
    expect((await findTicket(gh, ['45-export'], ok.f))?.key).toBe('#45');
    expect(await findTicket(gh, ['no ticket here'], fake().f)).toBeNull();
    await expect(findTicket(gh, ['#9'], fake([404, {}]).f)).rejects.toThrow(/could not find it/);
  });
});

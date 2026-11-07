// Issue trackers — send a verified finding to where the team already works: GitHub Issues,
// GitLab Issues (gitlab.com or the team's own GitLab), Jira (Cloud) or Linear. Each client speaks the tracker's documented REST / GraphQL API with the
// customer's own token; nothing here stores or logs the token. Errors come back as plain
// sentences ("the token was refused") that the dashboard can show as they are.

import { guardedFetch } from '@proov/safety';
import { privateTrackerHost, type ResolveHost } from './host.js';
import { ticketKey } from './keys.js';

export { privateTrackerHost, type ResolveHost } from './host.js';
export { fromTracker, ticketEvent, triggers, type TicketEvent, type TicketTrigger } from './events.js';
export { ticketKey } from './keys.js';

export type TrackerKind = 'github' | 'gitlab' | 'jira' | 'linear';

export interface GithubTracker {
  kind: 'github';
  /** A fine-grained token with "Issues: read and write" on the repository. */
  token: string;
  /** owner/name */
  repo: string;
}

export interface GitlabTracker {
  kind: 'gitlab';
  /** https://gitlab.com, or the team's own GitLab. */
  host: string;
  /** The project's path, group/name (subgroups included). */
  project: string;
  /** A project or personal access token with the "api" scope. */
  token: string;
}

export interface JiraTracker {
  kind: 'jira';
  /** https://your-team.atlassian.net */
  site: string;
  email: string;
  /** An API token from id.atlassian.com → Security → API tokens. */
  token: string;
  /** Project key, e.g. "WEB". */
  project: string;
  /** Issue type name; default "Bug". */
  issueType?: string;
}

export interface LinearTracker {
  kind: 'linear';
  /** A personal API key (Settings → Security & access → Personal API keys). */
  apiKey: string;
  /** Team key, e.g. "ENG". */
  team: string;
}

export type TrackerConfig = GithubTracker | GitlabTracker | JiraTracker | LinearTracker;

export interface NewIssue {
  title: string;
  /** Markdown. Jira gets it as plain paragraphs (Jira's own document format). */
  body: string;
  labels?: string[];
}

export interface CreatedIssue {
  /** "#12" (GitHub, GitLab), "WEB-34", "ENG-56" */
  key: string;
  url: string;
}

export const TRACKER_NAME: Record<TrackerKind, string> = { github: 'GitHub', gitlab: 'GitLab', jira: 'Jira', linear: 'Linear' };

/** A plain-language description of what is connected (shown in the dashboard, no secrets). */
export function trackerLabel(t: TrackerConfig): string {
  if (t.kind === 'github') return `GitHub · ${t.repo}`;
  if (t.kind === 'gitlab') return `GitLab · ${t.project}${new URL(t.host).host === 'gitlab.com' ? '' : ` on ${new URL(t.host).host}`}`;
  return t.kind === 'jira' ? `Jira · ${t.project} on ${new URL(t.site).host}` : `Linear · team ${t.team}`;
}

/** Why a configuration cannot work, or null. */
export function trackerProblem(t: TrackerConfig): string | null {
  if (t.kind === 'github') {
    if (!/^[\w.-]+\/[\w.-]+$/.test(t.repo)) return 'the repository must look like owner/name';
    if (t.token.length < 20) return 'paste the whole GitHub token';
  } else if (t.kind === 'gitlab') {
    let u: URL;
    try {
      u = new URL(t.host);
    } catch {
      return 'the GitLab address must look like https://gitlab.com';
    }
    if (u.protocol !== 'https:') return 'the GitLab address must use https';
    if (u.pathname.replace(/\/+$/, '') !== '') return 'give the GitLab address without a path — the project goes in its own field';
    if (!/^[\w.-]+(\/[\w.-]+)+$/.test(t.project)) return 'the GitLab project must look like group/name';
    if (t.token.length < 20) return 'paste the whole GitLab token';
  } else if (t.kind === 'jira') {
    let u: URL;
    try {
      u = new URL(t.site);
    } catch {
      return 'the Jira address must look like https://your-team.atlassian.net';
    }
    if (u.protocol !== 'https:') return 'the Jira address must use https';
    if (!/^[A-Z][A-Z0-9_]{1,19}$/.test(t.project)) return 'the Jira project key looks like WEB or SHOP (capital letters)';
    if (!/^[^@\s]+@[^@\s]+$/.test(t.email)) return 'enter the email of the Jira account the token belongs to';
    if (t.token.length < 10) return 'paste the whole Jira API token';
  } else {
    if (!/^[A-Z0-9]{1,10}$/i.test(t.team)) return 'the Linear team key looks like ENG';
    if (t.apiKey.length < 20) return 'paste the whole Linear API key';
  }
  return null;
}

class TrackerError extends Error {}

/** The key in its tracker's shape, or a refusal before any request is sent. */
function checkedKey(t: TrackerConfig, key: string): string {
  const k = ticketKey(t.kind, key);
  if (!k) throw new TrackerError(`"${key.slice(0, 40)}" is not a ticket of ${trackerLabel(t)}`);
  return k;
}

async function call(f: typeof fetch, url: string, init: RequestInit, what: string): Promise<unknown> {
  let res: Response;
  try {
    res = await f(url, { ...init, signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    throw new TrackerError(`${what} could not be reached (${(e as Error).message})`);
  }
  const text = await res.text();
  // A rate limit comes as 429, or as 403 with no requests left or a retry-after header (GitHub's
  // documented signals) — not a permission problem, so it must not read like one.
  if (res.status === 429 || (res.status === 403 && (res.headers.get('retry-after') !== null || res.headers.get('x-ratelimit-remaining') === '0'))) {
    const after = Number(res.headers.get('retry-after'));
    const reset = Number(res.headers.get('x-ratelimit-reset') ?? res.headers.get('ratelimit-reset'));
    const wait = after > 0 ? after : reset > 0 ? reset - Math.floor(Date.now() / 1000) : 60;
    throw new TrackerError(`${what} is limiting how fast requests can be made — try again in ${Math.max(1, Math.ceil(wait / 60))} minute(s)`);
  }
  if (res.status === 401) throw new TrackerError(`${what} refused the token — check it has not expired`);
  if (res.status === 403) throw new TrackerError(`${what} says the token may not do this — give it permission to create issues`);
  if (res.status === 404) throw new TrackerError(`${what} could not find it — check the name, or that the token can see it`);
  if (!res.ok) throw new TrackerError(`${what} answered HTTP ${res.status}: ${text.slice(0, 200)}`);
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new TrackerError(`${what} sent an answer Proov could not read`);
  }
}

const githubHeaders = (t: GithubTracker) => ({ authorization: `Bearer ${t.token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' });
const gitlabHeaders = (t: GitlabTracker) => ({ 'private-token': t.token, accept: 'application/json' });

const github = (t: GithubTracker, path: string, f: typeof fetch, init: RequestInit = {}) =>
  call(
    f,
    `https://api.github.com/repos/${t.repo}${path}`,
    { ...init, headers: { ...githubHeaders(t), 'content-type': 'application/json' } },
    'GitHub',
  );

// The team's own host (Jira, a self-managed GitLab) is never followed elsewhere: a redirect could
// lead the request, token and all, to another machine.
const jira = (t: JiraTracker, path: string, f: typeof fetch, init: RequestInit = {}) =>
  call(
    f,
    `${t.site.replace(/\/+$/, '')}/rest/api/3${path}`,
    { ...init, redirect: 'error', headers: { authorization: `Basic ${Buffer.from(`${t.email}:${t.token}`).toString('base64')}`, accept: 'application/json', 'content-type': 'application/json' } },
    'Jira',
  );

const gitlab = (t: GitlabTracker, path: string, f: typeof fetch, init: RequestInit = {}) =>
  call(
    f,
    `${t.host.replace(/\/+$/, '')}/api/v4/projects/${encodeURIComponent(t.project)}${path}`,
    { ...init, redirect: 'error', headers: { ...gitlabHeaders(t), 'content-type': 'application/json' } },
    'GitLab',
  );

async function linear(t: LinearTracker, query: string, variables: Record<string, unknown>, f: typeof fetch): Promise<Record<string, unknown>> {
  const out = (await call(
    f,
    'https://api.linear.app/graphql',
    { method: 'POST', headers: { authorization: t.apiKey, 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }) },
    'Linear',
  )) as { data?: Record<string, unknown>; errors?: { message: string }[] };
  if (out.errors?.length) throw new TrackerError(`Linear: ${out.errors[0]!.message}`);
  return out.data ?? {};
}

async function linearTeamId(t: LinearTracker, f: typeof fetch): Promise<string> {
  const data = await linear(t, 'query Team($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { id } } }', { key: t.team.toUpperCase() }, f);
  const id = (data['teams'] as { nodes?: { id: string }[] } | undefined)?.nodes?.[0]?.id;
  if (!id) throw new TrackerError(`Linear could not find a team with the key ${t.team.toUpperCase()}`);
  return id;
}

/** Jira Cloud's document format: one paragraph per line, code fences as code blocks. */
export function toJiraDoc(markdown: string): Record<string, unknown> {
  const content: Record<string, unknown>[] = [];
  const blocks = markdown.split(/```[a-z]*\n?/);
  blocks.forEach((block, i) => {
    if (i % 2 === 1) {
      if (block.trim()) content.push({ type: 'codeBlock', content: [{ type: 'text', text: block.replace(/\n$/, '') }] });
      return;
    }
    for (const line of block.split('\n')) {
      const text = line.replace(/^#+\s*/, '').replace(/\*\*/g, '').trim();
      if (text) content.push({ type: 'paragraph', content: jiraInline(text) });
    }
  });
  return { type: 'doc', version: 1, content };
}

// Only a link the Markdown itself wrote: site text is escaped (a bracket after a backslash), so stays text.
const MD_LINK = /(?<!\\)\[((?:[^\]\\]|\\.)+)\]\((https?:\/\/[^)\s]+)\)/g;
const unescapeMd = (s: string) => s.replace(/\\([\\`*_{}[\]<>!|~])/g, '$1');

function jiraInline(line: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  let at = 0;
  for (const m of line.matchAll(MD_LINK)) {
    if (m.index > at) out.push({ type: 'text', text: unescapeMd(line.slice(at, m.index)) });
    out.push({ type: 'text', text: unescapeMd(m[1]!), marks: [{ type: 'link', attrs: { href: m[2] } }] });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ type: 'text', text: unescapeMd(line.slice(at)) });
  return out;
}

/** Check the token and the target (repository, project, team) without creating anything. */
export async function checkTracker(t: TrackerConfig, f: typeof fetch = guardedFetch()): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    if (t.kind === 'github') {
      const repo = (await github(t, '', f)) as { has_issues?: boolean; permissions?: { push?: boolean; triage?: boolean } };
      if (repo.has_issues === false) return { ok: false, message: 'Issues are turned off for this repository' };
    } else if (t.kind === 'gitlab') {
      const project = (await gitlab(t, '', f)) as { issues_enabled?: boolean; issues_access_level?: string };
      if (project.issues_enabled === false || project.issues_access_level === 'disabled') return { ok: false, message: 'Issues are turned off for this GitLab project' };
    } else if (t.kind === 'jira') {
      await jira(t, `/project/${encodeURIComponent(t.project)}`, f);
    } else {
      await linearTeamId(t, f);
    }
    return { ok: true };
  } catch (e) {
    if (e instanceof TrackerError) return { ok: false, message: e.message };
    throw e;
  }
}

/** Create one issue. Throws an Error with a plain-language message when the tracker refuses. */
export async function createIssue(t: TrackerConfig, issue: NewIssue, f: typeof fetch = guardedFetch()): Promise<CreatedIssue> {
  if (t.kind === 'github') {
    const out = (await github(t, '/issues', f, { method: 'POST', body: JSON.stringify({ title: issue.title, body: issue.body, labels: issue.labels ?? [] }) })) as {
      number: number;
      html_url: string;
    };
    return { key: `#${out.number}`, url: out.html_url };
  }
  if (t.kind === 'gitlab') {
    const out = (await gitlab(t, '/issues', f, { method: 'POST', body: JSON.stringify({ title: issue.title.slice(0, 255), description: issue.body, labels: (issue.labels ?? []).join(',') }) })) as {
      iid: number;
      web_url: string;
    };
    return { key: `#${out.iid}`, url: out.web_url };
  }
  if (t.kind === 'jira') {
    const out = (await jira(t, '/issue', f, {
      method: 'POST',
      body: JSON.stringify({
        fields: {
          project: { key: t.project },
          summary: issue.title.slice(0, 250),
          issuetype: { name: t.issueType ?? 'Bug' },
          description: toJiraDoc(issue.body),
          labels: (issue.labels ?? []).map((l) => l.replace(/\s+/g, '-')),
        },
      }),
    })) as { key: string };
    return { key: out.key, url: `${t.site.replace(/\/+$/, '')}/browse/${out.key}` };
  }
  const teamId = await linearTeamId(t, f);
  const data = await linear(
    t,
    'mutation Create($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url } } }',
    { input: { teamId, title: issue.title, description: issue.body } },
    f,
  );
  const created = data['issueCreate'] as { success?: boolean; issue?: { identifier: string; url: string } } | undefined;
  if (!created?.success || !created.issue) throw new TrackerError('Linear did not create the issue');
  return { key: created.issue.identifier, url: created.issue.url };
}

/** What happened to an issue when Proov found its problem again. */
/** 'closed-after': the team closed it after the scan that found it — that scan saw the problem
 *  before their fix, so nothing is reopened. */
export type FoundAgain = 'open' | 'reopened' | 'commented' | 'closed-after';

/** Proov found a problem again whose issue the team had closed: GitHub and GitLab reopen the
 *  issue; Jira and Linear get a comment (reopening there goes through each team's own workflow). An issue
 *  that is still open is left as it is. */
export async function issueFoundAgain(t: TrackerConfig, raw: string, comment: string, seenAt: Date, f: typeof fetch = guardedFetch()): Promise<FoundAgain> {
  const key = checkedKey(t, raw);
  const after = (closed: string | null | undefined) => !!closed && new Date(closed).getTime() > seenAt.getTime();
  if (t.kind === 'github') {
    const n = key.replace(/^#/, '');
    const issue = (await github(t, `/issues/${n}`, f)) as { state?: string; closed_at?: string | null };
    if (issue.state !== 'closed') return 'open';
    if (after(issue.closed_at)) return 'closed-after';
    await github(t, `/issues/${n}`, f, { method: 'PATCH', body: JSON.stringify({ state: 'open', state_reason: 'reopened' }) });
    await github(t, `/issues/${n}/comments`, f, { method: 'POST', body: JSON.stringify({ body: comment }) });
    return 'reopened';
  }
  if (t.kind === 'gitlab') {
    const n = key.replace(/^#/, '');
    const issue = (await gitlab(t, `/issues/${n}`, f)) as { state?: string; closed_at?: string | null };
    if (issue.state !== 'closed') return 'open';
    if (after(issue.closed_at)) return 'closed-after';
    await gitlab(t, `/issues/${n}`, f, { method: 'PUT', body: JSON.stringify({ state_event: 'reopen' }) });
    await gitlab(t, `/issues/${n}/notes`, f, { method: 'POST', body: JSON.stringify({ body: comment }) });
    return 'reopened';
  }
  if (t.kind === 'jira') {
    const issue = (await jira(t, `/issue/${encodeURIComponent(key)}?fields=status,resolutiondate`, f)) as { fields?: { status?: { statusCategory?: { key?: string } }; resolutiondate?: string | null } };
    if (issue.fields?.status?.statusCategory?.key !== 'done') return 'open';
    if (after(issue.fields.resolutiondate)) return 'closed-after';
    await jira(t, `/issue/${encodeURIComponent(key)}/comment`, f, { method: 'POST', body: JSON.stringify({ body: toJiraDoc(comment) }) });
    return 'commented';
  }
  const data = await linear(t, 'query Issue($id: String!) { issue(id: $id) { id state { type } completedAt canceledAt } }', { id: key }, f);
  const issue = data['issue'] as { id?: string; state?: { type?: string }; completedAt?: string | null; canceledAt?: string | null } | undefined;
  if (!issue?.id || !['completed', 'canceled'].includes(issue.state?.type ?? '')) return 'open';
  if (after(issue.completedAt ?? issue.canceledAt)) return 'closed-after';
  await linear(t, 'mutation Comment($input: CommentCreateInput!) { commentCreate(input: $input) { success } }', { input: { issueId: issue.id, body: comment } }, f);
  return 'commented';
}

/** A ticket as text, for testing the change it asks for: title, description and the first comments. */
export interface Ticket {
  key: string;
  title: string;
  body: string;
  url: string;
  labels: string[];
  state: string;
  /** The changed files, when the ticket is a pull request. */
  files?: TicketFile[];
}

export interface TicketFile {
  path: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
}

const BODY_MAX = 6000;
const COMMENT_MAX = 1000;
const COMMENTS = 8;
const PULL_FILES = 100;
const PATCH_MAX = 4000;
const PATCH_TOTAL = 20_000;
/** Proov's own past result on a ticket says nothing about what the change should do. */
const OWN_COMMENT = '**Proov tested this change:**';

/** A pull request's files, with as much of each patch as the budget leaves. */
async function pullFiles(t: GithubTracker, n: string, f: typeof fetch): Promise<TicketFile[]> {
  const files = (await github(t, `/pulls/${n}/files?per_page=${PULL_FILES}`, f)) as { filename?: string; status?: string; additions?: number; deletions?: number; patch?: string }[];
  let left = PATCH_TOTAL;
  return files.flatMap((x) => {
    if (!x.filename) return [];
    const patch = x.patch && left > 0 ? x.patch.slice(0, Math.min(PATCH_MAX, left)) : undefined;
    if (patch) left -= patch.length;
    return [{ path: x.filename, status: x.status === 'removed' ? 'deleted' : (x.status ?? 'modified'), additions: x.additions ?? 0, deletions: x.deletions ?? 0, ...(patch ? { patch } : {}) }];
  });
}
const clip = (s: string | null | undefined, n: number) => ((s ?? '').length > n ? `${(s ?? '').slice(0, n)} …` : (s ?? ''));
const withComments = (body: string, comments: string[]) =>
  [clip(body, BODY_MAX), ...comments.filter((c) => c.trim()).slice(0, COMMENTS).map((c) => `Comment: ${clip(c, COMMENT_MAX)}`)].filter(Boolean).join('\n\n');

/** Plain text out of Jira Cloud's document format: one line per block, "- " before list items. */
export function fromJiraDoc(doc: unknown): string {
  const lines: string[] = [];
  const walk = (n: unknown, prefix: string): string => {
    if (!n || typeof n !== 'object') return '';
    const node = n as { type?: string; text?: string; content?: unknown[] };
    if (node.type === 'text') return node.text ?? '';
    if (node.type === 'hardBreak') return '\n';
    const kids = node.content ?? [];
    if (['paragraph', 'heading', 'codeBlock', 'blockquote'].includes(node.type ?? '')) {
      const text = kids.map((k) => walk(k, prefix)).join('');
      if (text.trim()) lines.push(prefix + text.trim());
      return '';
    }
    if (node.type === 'listItem') {
      for (const k of kids) walk(k, '- ');
      return '';
    }
    return kids.map((k) => walk(k, prefix)).join('');
  };
  walk(doc, '');
  return lines.join('\n');
}

// Custom fields a team uses to say what "done" means for a ticket.
const CRITERIA_FIELD = /acceptance|criteria|definition of done|steps to reproduce|expected (result|behaviou?r)|test (steps|cases)|how to test/i;

/** A Jira field's value as text: plain text, a document, a list, or a chosen option. */
export function jiraFieldText(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (Array.isArray(v)) return v.map((x) => jiraFieldText(x)).filter(Boolean).map((x) => `- ${x}`).join('\n');
  if (!v || typeof v !== 'object') return '';
  const o = v as { type?: string; value?: unknown; name?: unknown };
  if (o.type === 'doc') return fromJiraDoc(o);
  return typeof o.value === 'string' ? o.value.trim() : typeof o.name === 'string' ? o.name.trim() : '';
}

/** Read a ticket (an issue's title, description and first comments) with the team's own token. */
export async function readIssue(t: TrackerConfig, raw: string, f: typeof fetch = guardedFetch()): Promise<Ticket> {
  const key = checkedKey(t, raw);
  if (t.kind === 'github') {
    const n = key.replace(/^#/, '');
    const issue = (await github(t, `/issues/${n}`, f)) as { title?: string; body?: string | null; html_url?: string; state?: string; labels?: ({ name?: string } | string)[] ; pull_request?: unknown };
    const comments = (await github(t, `/issues/${n}/comments?per_page=${COMMENTS}`, f)) as { body?: string }[];
    return {
      key: `#${n}`,
      title: issue.title ?? '',
      body: withComments(issue.body ?? '', comments.map((c) => c.body ?? '').filter((c) => !c.startsWith(OWN_COMMENT))),
      url: issue.html_url ?? '',
      labels: (issue.labels ?? []).map((l) => (typeof l === 'string' ? l : (l.name ?? ''))).filter(Boolean),
      state: issue.state ?? '',
      ...(issue.pull_request ? { files: await pullFiles(t, n, f) } : {}),
    };
  }
  if (t.kind === 'gitlab') {
    const n = key.replace(/^#/, '');
    const issue = (await gitlab(t, `/issues/${n}`, f)) as { title?: string; description?: string | null; web_url?: string; state?: string; labels?: string[] };
    const notes = (await gitlab(t, `/issues/${n}/notes?per_page=${COMMENTS}&sort=asc`, f)) as { body?: string; system?: boolean }[];
    return {
      key: `#${n}`,
      title: issue.title ?? '',
      body: withComments(issue.description ?? '', notes.filter((x) => !x.system && !x.body?.startsWith(OWN_COMMENT)).map((x) => x.body ?? '')),
      url: issue.web_url ?? '',
      labels: issue.labels ?? [],
      state: issue.state ?? '',
    };
  }
  if (t.kind === 'jira') {
    // Every field with its name, so acceptance criteria kept in a custom field are read too.
    const issue = (await jira(t, `/issue/${encodeURIComponent(key)}?fields=*all&expand=names`, f)) as {
      key?: string;
      names?: Record<string, string>;
      fields?: { summary?: string; description?: unknown; status?: { name?: string }; labels?: string[]; comment?: { comments?: { body?: unknown }[] } } & Record<string, unknown>;
    };
    const k = issue.key ?? key;
    const criteria = Object.entries(issue.names ?? {})
      .filter(([id, name]) => id.startsWith('customfield_') && CRITERIA_FIELD.test(name))
      .map(([id, name]) => {
        const text = jiraFieldText(issue.fields?.[id]);
        return text ? `${name}:\n${text}` : '';
      })
      .filter(Boolean);
    return {
      key: k,
      title: issue.fields?.summary ?? '',
      body: withComments([fromJiraDoc(issue.fields?.description), ...criteria].filter(Boolean).join('\n\n'), (issue.fields?.comment?.comments ?? []).map((c) => fromJiraDoc(c.body))),
      url: `${t.site.replace(/\/+$/, '')}/browse/${k}`,
      labels: issue.fields?.labels ?? [],
      state: issue.fields?.status?.name ?? '',
    };
  }
  const data = await linear(
    t,
    `query Issue($id: String!) { issue(id: $id) { identifier title description url state { name } labels { nodes { name } } comments(first: ${COMMENTS}) { nodes { body } } } }`,
    { id: key },
    f,
  );
  const issue = data['issue'] as
    | { identifier?: string; title?: string; description?: string | null; url?: string; state?: { name?: string }; labels?: { nodes?: { name: string }[] }; comments?: { nodes?: { body?: string }[] } }
    | undefined;
  if (!issue?.identifier) throw new TrackerError(`Linear could not find ${key}`);
  return {
    key: issue.identifier,
    title: issue.title ?? '',
    body: withComments(issue.description ?? '', (issue.comments?.nodes ?? []).map((c) => c.body ?? '')),
    url: issue.url ?? '',
    labels: (issue.labels?.nodes ?? []).map((l) => l.name),
    state: issue.state?.name ?? '',
  };
}

// Words shaped like a ticket key that are names of standards (the UTF, ISO and SHA families), not tickets.
const NOT_A_KEY = new Set(['UTF', 'ISO', 'SHA', 'RFC', 'CVE', 'AES', 'RSA', 'HTTP', 'TLS', 'SSL', 'ES', 'ECMA', 'WCAG', 'MD', 'IPV']);

/** The tickets a branch name, pull-request title or commit message names, for this tracker: a hash
 *  number or a number-led branch for GitHub and GitLab, the tracker's own key and number otherwise. */
export function ticketRefs(t: TrackerConfig, texts: string[]): string[] {
  const out: string[] = [];
  const add = (k: string) => {
    if (!out.includes(k)) out.push(k);
  };
  for (const text of texts) {
    if (t.kind === 'github' || t.kind === 'gitlab') {
      for (const m of text.matchAll(/(?:^|[\s(\[])#(\d{1,7})\b|\/issues\/(\d{1,7})\b/g)) add(`#${m[1] ?? m[2]}`);
      const branch = /^(?:[\w.-]+\/)?(\d{1,7})-[a-z0-9]/i.exec(text.trim());
      if (branch && !/\s/.test(text.trim())) add(`#${branch[1]}`);
      continue;
    }
    const prefix = (t.kind === 'jira' ? t.project : t.team).toUpperCase();
    for (const m of text.matchAll(/\b([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,7})\b/g)) {
      const p = m[1]!.toUpperCase();
      if (p === prefix && !NOT_A_KEY.has(p)) add(`${p}-${m[2]}`);
    }
  }
  return out;
}

// A comment that opens with Proov's mark replaces Proov's last one with it, so a ticket shows one result.
const OWN_MARK = /^<!-- proov:[a-z-]+ -->\n?/;
const COMMENTS_PER_PAGE = 100;
const MAX_COMMENT_PAGES = 10;

interface PostedComment {
  id: number;
  body?: string;
  author: string | undefined;
}

/** The id of this token's own last comment with this mark, or null. A comment by anyone else with
 *  the same words is left alone. If it cannot be told, a new comment goes up, as losing a result is worse. */
async function ownLast(whoAmI: () => Promise<string | undefined>, comments: (page: number) => Promise<PostedComment[]>, mark: string): Promise<number | null> {
  try {
    const me = await whoAmI();
    let last: number | null = null;
    for (let page = 1; page <= MAX_COMMENT_PAGES; page++) {
      const read = await comments(page);
      last = read.filter((c) => me && c.author === me && c.body?.startsWith(mark)).at(-1)?.id ?? last;
      if (read.length < COMMENTS_PER_PAGE) return last;
    }
    // More than could be read: the last one found may not be the newest, so it is left as it is.
    return null;
  } catch (e) {
    console.warn(`[trackers] Proov's last comment could not be found, so a new one goes up: ${(e as Error).message}`);
    return null;
  }
}

/** Adds a comment (Markdown; Jira gets its document format) to an existing ticket. */
export async function commentOnIssue(t: TrackerConfig, raw: string, markdown: string, f: typeof fetch = guardedFetch()): Promise<void> {
  const key = checkedKey(t, raw);
  const mark = OWN_MARK.exec(markdown)?.[0].trim();
  const plain = markdown.replace(OWN_MARK, '');
  if (t.kind === 'github') {
    const issue = key.replace(/^#/, '');
    const body = JSON.stringify({ body: markdown });
    const last = mark
      ? await ownLast(
          async () => ((await call(f, 'https://api.github.com/user', { headers: githubHeaders(t) }, 'GitHub')) as { login?: string }).login,
          async (page) => ((await github(t, `/issues/${issue}/comments?per_page=${COMMENTS_PER_PAGE}&page=${page}`, f)) as { id: number; body?: string; user?: { login?: string } }[]).map((c) => ({ id: c.id, ...(c.body ? { body: c.body } : {}), author: c.user?.login })),
          mark,
        )
      : null;
    if (last) await github(t, `/issues/comments/${last}`, f, { method: 'PATCH', body });
    else await github(t, `/issues/${issue}/comments`, f, { method: 'POST', body });
    return;
  }
  if (t.kind === 'gitlab') {
    const issue = key.replace(/^#/, '');
    const body = JSON.stringify({ body: markdown });
    const last = mark
      ? await ownLast(
          async () => ((await call(f, `${t.host.replace(/\/+$/, '')}/api/v4/user`, { redirect: 'error', headers: gitlabHeaders(t) }, 'GitLab')) as { username?: string }).username,
          async (page) => ((await gitlab(t, `/issues/${issue}/notes?per_page=${COMMENTS_PER_PAGE}&page=${page}&sort=asc`, f)) as { id: number; body?: string; author?: { username?: string } }[]).map((c) => ({ id: c.id, ...(c.body ? { body: c.body } : {}), author: c.author?.username })),
          mark,
        )
      : null;
    if (last) await gitlab(t, `/issues/${issue}/notes/${last}`, f, { method: 'PUT', body });
    else await gitlab(t, `/issues/${issue}/notes`, f, { method: 'POST', body });
    return;
  }
  if (t.kind === 'jira') {
    await jira(t, `/issue/${encodeURIComponent(key)}/comment`, f, { method: 'POST', body: JSON.stringify({ body: toJiraDoc(plain) }) });
    return;
  }
  const data = await linear(t, 'query Issue($id: String!) { issue(id: $id) { id } }', { id: key }, f);
  const id = (data['issue'] as { id?: string } | undefined)?.id;
  if (!id) throw new TrackerError(`Linear could not find ${key}`);
  await linear(t, 'mutation Comment($input: CommentCreateInput!) { commentCreate(input: $input) { success } }', { input: { issueId: id, body: plain } }, f);
}

/** commentOnIssue, after checking again that the team's own tracker address leads to the internet. */
export async function commentOnIssueChecked(t: TrackerConfig, key: string, markdown: string, o: { resolve?: ResolveHost; f?: typeof fetch } = {}): Promise<void> {
  const closed = await privateTrackerHost(t, o.resolve);
  if (closed) throw new TrackerError(closed);
  await commentOnIssue(t, key, markdown, o.f);
}

/** findTicket, after checking again that the team's own tracker address leads to the internet. */
export async function findTicketChecked(t: TrackerConfig, texts: string[], o: { resolve?: ResolveHost; f?: typeof fetch } = {}): Promise<Ticket | null> {
  const closed = await privateTrackerHost(t, o.resolve);
  if (closed) throw new TrackerError(closed);
  return findTicket(t, texts, o.f);
}

/** The first ticket these texts name that the tracker can open, or null when they name none. A
 *  named ticket the tracker refuses is reported, not skipped, so a wrong key is noticed. */
export async function findTicket(t: TrackerConfig, texts: string[], f: typeof fetch = guardedFetch()): Promise<Ticket | null> {
  const refs = ticketRefs(t, texts).slice(0, 3);
  let lastError: Error | null = null;
  for (const key of refs) {
    try {
      return await readIssue(t, key, f);
    } catch (e) {
      lastError = e as Error;
    }
  }
  if (lastError) throw lastError;
  return null;
}

// The change a CI run is testing, read from git and the CI's own variables (GitHub Actions, GitLab
// CI): the files against the target branch, the pull request's title and description, the commits.

import type { ChangeInput } from '@proov/client';

/** Runs a command and returns its output; throws when it fails. */
export type Run = (cmd: string, args: string[]) => string;

const PATCHED_FILES = 30;
const PATCH_MAX = 4000;
// Listed by name but not quoted: lockfiles, build output and minified code say nothing a tester reads.
const NOT_QUOTED = /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|Cargo\.lock|go\.sum|composer\.lock)$|(^|\/)(dist|build|vendor|node_modules)\/|\.min\.(js|css)$|\.(png|jpe?g|gif|webp|svg|ico|woff2?|pdf)$/i;

const STATUS: Record<string, string> = { A: 'added', M: 'modified', D: 'deleted', R: 'renamed', C: 'copied', T: 'modified' };

export interface ChangeOptions {
  /** The branch or commit to compare with; by default the pull request's target branch, else origin/main. */
  base?: string;
  /** What the change does, in the team's words (else the pull request's description). */
  summary?: string;
  /** A ticket key or link. */
  ticket?: string;
  readFile?: (path: string) => string;
}

/** The comparison point a CI run offers: GitLab's own merge base, the pull request's target, or main. */
export function baseRef(env: Record<string, string | undefined>, base?: string): string {
  if (base) return base;
  if (env['CI_MERGE_REQUEST_DIFF_BASE_SHA']) return env['CI_MERGE_REQUEST_DIFF_BASE_SHA'];
  if (env['GITHUB_BASE_REF']) return `origin/${env['GITHUB_BASE_REF']}`;
  if (env['CI_MERGE_REQUEST_TARGET_BRANCH_NAME']) return `origin/${env['CI_MERGE_REQUEST_TARGET_BRANCH_NAME']}`;
  return 'origin/main';
}

/** The pull request's title and description, from the CI's variables or GitHub's event file. */
function pullRequest(env: Record<string, string | undefined>, readFile?: (path: string) => string): { title?: string; body?: string } {
  if (env['CI_MERGE_REQUEST_TITLE']) return { title: env['CI_MERGE_REQUEST_TITLE'], ...(env['CI_MERGE_REQUEST_DESCRIPTION'] ? { body: env['CI_MERGE_REQUEST_DESCRIPTION'] } : {}) };
  const path = env['GITHUB_EVENT_PATH'];
  if (!path || !readFile) return {};
  try {
    const pr = (JSON.parse(readFile(path)) as { pull_request?: { title?: string; body?: string | null } }).pull_request;
    return { ...(pr?.title ? { title: pr.title } : {}), ...(pr?.body ? { body: pr.body } : {}) };
  } catch {
    return {};
  }
}

/** Reads the change from git and the CI; a plain problem when git cannot compare. */
export function gitChange(env: Record<string, string | undefined>, run: Run, o: ChangeOptions = {}): ChangeInput | { error: string } {
  const base = baseRef(env, o.base);
  const range = `${base}...HEAD`;
  let numstat: string;
  let names: string;
  try {
    numstat = run('git', ['diff', '--numstat', range]);
    names = run('git', ['diff', '--name-status', range]);
  } catch {
    return { error: `git could not compare with ${base}: fetch the full history first (GitHub: actions/checkout with fetch-depth: 0), or pass --base` };
  }
  const counts = new Map<string, { additions: number; deletions: number }>();
  for (const line of numstat.split('\n').filter(Boolean)) {
    const [add, del, ...rest] = line.split('\t');
    const path = rest.at(-1) ?? '';
    counts.set(path, { additions: Number(add) || 0, deletions: Number(del) || 0 });
  }
  const files: NonNullable<ChangeInput['files']> = [];
  for (const line of names.split('\n').filter(Boolean)) {
    const [code = 'M', ...paths] = line.split('\t');
    const path = paths.at(-1);
    if (!path) continue;
    files.push({ path, status: STATUS[code[0] ?? 'M'] ?? 'modified', ...(counts.get(path) ?? {}) });
  }
  for (const f of files.filter((x) => x.status !== 'deleted' && !NOT_QUOTED.test(x.path)).slice(0, PATCHED_FILES)) {
    try {
      const patch = run('git', ['diff', '-U2', range, '--', f.path]);
      if (patch.trim()) f.patch = patch.slice(0, PATCH_MAX);
    } catch {
      // A file git cannot show a patch for is still listed by name.
    }
  }
  const tryRun = (args: string[]) => {
    try {
      return run('git', args).trim();
    } catch {
      return '';
    }
  };
  const branch = env['GITHUB_HEAD_REF'] || env['CI_MERGE_REQUEST_SOURCE_BRANCH_NAME'] || env['CI_COMMIT_REF_NAME'] || tryRun(['rev-parse', '--abbrev-ref', 'HEAD']);
  const commit = tryRun(['rev-parse', 'HEAD']);
  const commits = tryRun(['log', '--format=%s', `${base}..HEAD`]).split('\n').filter(Boolean).slice(0, 20);
  const pr = pullRequest(env, o.readFile);
  const summary = (o.summary ?? pr.body ?? '').trim();
  const refTexts = [o.ticket, branch, pr.title, pr.body?.slice(0, 2000), ...commits].filter((t): t is string => !!t && !!t.trim());
  return {
    ...(summary ? { summary: summary.slice(0, 4000) } : {}),
    ...(refTexts.length ? { refTexts } : {}),
    ...(files.length ? { files } : {}),
    ...(branch ? { branch } : {}),
    ...(commit ? { commit } : {}),
    ...(pr.title ? { title: pr.title } : {}),
  };
}

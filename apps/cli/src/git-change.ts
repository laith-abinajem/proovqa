// The change a CI run is testing, read from git and the CI's own variables (GitHub Actions, GitLab
// CI): the files against the target branch, the pull request's title and description, the commits.

import type { ChangeInput } from '@proov/client';

/** Runs a command and returns its output; throws when it fails. */
export type Run = (cmd: string, args: string[]) => string;

const PATCHED_FILES = 30;
const PATCH_MAX = 4000;
// Listed by name but not quoted: lockfiles, build output and minified code say nothing a tester reads.
const NOT_QUOTED = /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|Cargo\.lock|go\.sum|composer\.lock)$|(^|\/)(dist|build|vendor|node_modules)\/|\.min\.(js|css)$|\.(png|jpe?g|gif|webp|svg|ico|woff2?|pdf)$/i;

// Not places a change can break for a user: tests, docs and settings that happen to name a function.
const NOT_REACHABLE = /(^|\/)(__tests__|tests?|spec|e2e|docs?)\/|\.(test|spec|e2e)\.|_test\.(go|py)$|\.(md|txt|json|ya?ml|toml|lock)$/i;
// Too common to say anything when searched for by name.
const TOO_COMMON = new Set(['func', 'def', 'class', 'if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'constructor', 'init', 'main', 'test', 'it', 'describe', 'render', 'get', 'set', 'run', 'call', 'apply', 'then', 'map', 'filter', 'handler', 'index', 'default', 'new', 'async', 'await']);
const DECLARES = [
  /\bfunction\s*\*?\s+([A-Za-z_$][\w$]*)/,
  /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\b|function\b|\([^)]*\)\s*(?::[^=]+)?=>|[A-Za-z_$][\w$]*\s*=>)/,
  /\bdef\s+([A-Za-z_]\w*)/,
  /\bfunc\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/,
  /\bclass\s+([A-Za-z_]\w*)/,
  /\b(?:public|private|protected)\s+(?:static\s+)?(?:async\s+)?(?:[\w<>[\],]+\s+)?([A-Za-z_]\w*)\s*\(/,
  /^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^;]*\)\s*(?::\s*[^{=;]+)?\{\s*$/,
];
const MAX_SYMBOLS = 10;
const MAX_USED_IN = 15;

/** The functions and classes a patch touches: named in a changed line, or the one git names around a hunk. */
export function changedSymbols(patch: string): string[] {
  const found = new Set<string>();
  const add = (line: string) => {
    for (const re of DECLARES) {
      const name = re.exec(line)?.[1];
      if (name && name.length > 2 && !TOO_COMMON.has(name)) found.add(name);
    }
  };
  // Context lines count until a hunk's first change: the function around the change often starts there.
  let beforeChange = false;
  for (const line of patch.split('\n')) {
    const hunk = /^@@ [^@]* @@ ?(.*)$/.exec(line);
    if (hunk) {
      add(hunk[1]!);
      beforeChange = true;
    } else if (/^[+-](?![+-])/.test(line)) {
      add(line.slice(1));
      beforeChange = false;
    } else if (beforeChange && line.startsWith(' ')) add(line.slice(1));
  }
  return [...found];
}

const ROUTE = /(?:\.|::|@\w*\.?)(get|post|put|patch|delete)\(\s*['"`](\/[^'"`\s)]*)['"`]/gi;
const MAX_ROUTES = 40;

/** The endpoints a source file declares: Express, Fastify, Koa, Hono, FastAPI, Flask's verbs, Gin, Echo, Laravel. */
export function routesIn(source: string): string[] {
  return [...source.matchAll(ROUTE)].map((m) => `${m[1]!.toUpperCase()} ${m[2]!}`);
}

/** What else in the repository uses the changed code, by name: `git grep` needs no build and knows no language. */
function impactOf(files: NonNullable<ChangeInput['files']>, run: Run): NonNullable<ChangeInput['impact']> {
  const changed = new Set(files.map((f) => f.path));
  const declaredIn = new Map<string, string>();
  for (const f of files) for (const s of changedSymbols(f.patch ?? '')) if (!declaredIn.has(s)) declaredIn.set(s, f.path);
  const impact: NonNullable<ChangeInput['impact']> = [];
  for (const [symbol, changedIn] of [...declaredIn].slice(0, MAX_SYMBOLS)) {
    let listed: string;
    try {
      listed = run('git', ['grep', '-l', '-w', '-F', '--', symbol]);
    } catch {
      // git grep exits 1 when nothing else names it.
      continue;
    }
    const users = listed.split('\n').filter((p) => p && !changed.has(p) && !NOT_REACHABLE.test(p) && !NOT_QUOTED.test(p));
    if (users.length) impact.push({ symbol, changedIn, usedIn: users.slice(0, MAX_USED_IN), ...(users.length > MAX_USED_IN ? { total: users.length } : {}) });
  }
  return impact;
}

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
  const impact = impactOf(files, run);
  const routes = new Set<string>();
  for (const path of [...files.filter((f) => f.status !== 'deleted').map((f) => f.path), ...impact.flatMap((i) => i.usedIn)]) {
    if (NOT_QUOTED.test(path) || NOT_REACHABLE.test(path)) continue;
    try {
      for (const r of routesIn(run('git', ['show', `HEAD:${path}`]))) routes.add(r);
    } catch {
      // A file git cannot show has no routes to read; the rest of the change still stands.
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
    ...(impact.length ? { impact } : {}),
    ...(routes.size ? { routes: [...routes].slice(0, MAX_ROUTES) } : {}),
    ...(branch ? { branch } : {}),
    ...(commit ? { commit } : {}),
    ...(pr.title ? { title: pr.title } : {}),
  };
}

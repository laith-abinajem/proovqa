import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { baseRef, changedSymbols, gitChange, routesIn, type Run } from './git-change.js';

/** A fake git: answers each command from a table, or fails like git does for an unknown base. */
function git(table: Record<string, string>): Run & { calls: string[] } {
  const calls: string[] = [];
  const run = ((cmd: string, args: string[]) => {
    const key = `${cmd} ${args.join(' ')}`;
    calls.push(key);
    if (!(key in table)) throw new Error(`fatal: bad revision for ${key}`);
    return table[key]!;
  }) as Run & { calls: string[] };
  run.calls = calls;
  return run;
}

const R = 'origin/main...HEAD';

describe('baseRef', () => {
  it('uses --base, GitLab’s merge base, the pull request’s target, or main', () => {
    expect(baseRef({}, 'release')).toBe('release');
    expect(baseRef({ CI_MERGE_REQUEST_DIFF_BASE_SHA: 'abc123', GITHUB_BASE_REF: 'dev' })).toBe('abc123');
    expect(baseRef({ GITHUB_BASE_REF: 'dev' })).toBe('origin/dev');
    expect(baseRef({ CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'develop' })).toBe('origin/develop');
    expect(baseRef({})).toBe('origin/main');
  });
});

describe('changedSymbols', () => {
  it('names what a patch changes, in any common language, and the function git names around a hunk', () => {
    expect(changedSymbols('@@ -10,7 +10,7 @@ export async function verifyToken(raw) {\n   const a = 1;\n-  return x;\n+  return y;')).toEqual(['verifyToken']);
    expect(changedSymbols('+function totalOf(items) {\n+export const taxOf = (n) => n;\n-const round = async (n) => n;')).toEqual(['totalOf', 'taxOf', 'round']);
    expect(changedSymbols('+def charge_card(amount):\n+class InvoiceService:')).toEqual(['charge_card', 'InvoiceService']);
    expect(changedSymbols('+func (s *Server) HandleLogin(w http.ResponseWriter) {')).toEqual(['HandleLogin']);
    expect(changedSymbols('+  public Invoice findById(long id) {\n+  private async loadUser(id: string): Promise<User> {')).toEqual(['findById', 'loadUser']);
  });

  it('reads the function around a change from the hunk’s context: git names none when it starts the file', () => {
    expect(changedSymbols('@@ -1,4 +1,5 @@\n export function verifySession(req) {\n   const sid = req.cookies.sid;\n-  return a;\n+  return b;\n }\n function unrelatedAfter() {')).toEqual(['verifySession']);
  });

  it('leaves out control flow, common names, plain lines and the file headers', () => {
    expect(changedSymbols('--- a/x.ts\n+++ b/x.ts\n+  if (a) {\n+  for (const b of c) {\n+const total = 5;\n+function run() {\n+return total;')).toEqual([]);
  });
});

describe('routesIn', () => {
  it('reads an endpoint however common frameworks declare it', () => {
    expect(routesIn(`router.get('/api/invoices/:id', h);\napp.post("/api/invoices", h);\nfastify.patch(\`/a/b\`, h);`)).toEqual(['GET /api/invoices/:id', 'POST /api/invoices', 'PATCH /a/b']);
    expect(routesIn(`@app.get("/items/{id}")\n@router.post('/items')\nRoute::put('/users/{id}', x);\nr.GET("/health", h)`)).toEqual(['GET /items/{id}', 'POST /items', 'PUT /users/{id}', 'GET /health']);
  });

  it('leaves out what is not an address', () => {
    expect(routesIn(`map.get('key');\ncache.get(id);\nheaders.get('content-type');`)).toEqual([]);
  });
});

describe('a real repository', () => {
  it('finds what uses a function changed in the middle of a file, and the routes in those files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'proov-git-change-'));
    const run: Run = (cmd, args) => execFileSync(cmd, args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const write = (path: string, text: string) => {
      mkdirSync(join(dir, path, '..'), { recursive: true });
      writeFileSync(join(dir, path), text);
    };
    run('git', ['init', '-q', '-b', 'main']);
    run('git', ['config', 'user.email', 'qa@example.test']);
    run('git', ['config', 'user.name', 'QA']);
    write('src/auth.ts', 'export function verifySession(req) {\n  const sid = req.cookies.sid;\n  return sessions.get(sid);\n}\n');
    write('src/api/invoices.ts', "import { verifySession } from '../auth';\nrouter.get('/api/invoices/:id', (req, res) => verifySession(req) && res.json({}));\n");
    write('src/auth.test.ts', "import { verifySession } from './auth';\ntest('x', () => verifySession({}));\n");
    run('git', ['add', '.']);
    run('git', ['commit', '-q', '-m', 'first']);
    run('git', ['checkout', '-q', '-b', 'change']);
    write('src/auth.ts', 'export function verifySession(req) {\n  const sid = req.cookies.sid;\n  return fresh(sessions.get(sid));\n}\n');
    run('git', ['commit', '-q', '-am', 'expire sessions']);
    expect(gitChange({}, run, { base: 'main' })).toMatchObject({
      impact: [{ symbol: 'verifySession', changedIn: 'src/auth.ts', usedIn: ['src/api/invoices.ts'] }],
      routes: ['GET /api/invoices/:id'],
    });
  });
});

describe('what else uses the changed code', () => {
  const change = (extra: Record<string, string>) => ({
    [`git diff --numstat ${R}`]: '1\t1\tsrc/auth.ts\n',
    [`git diff --name-status ${R}`]: 'M\tsrc/auth.ts\n',
    [`git diff -U2 ${R} -- src/auth.ts`]: '@@ -1 +1 @@ function verifyToken(t) {\n-old\n+new',
    'git rev-parse HEAD': 'abc\n',
    'git log --format=%s origin/main..HEAD': '',
    ...extra,
  });

  it('lists the code that uses it, not the file itself, tests, docs or settings', () => {
    const c = gitChange({}, git(change({ 'git grep -l -w -F -- verifyToken': 'src/auth.ts\napi/invoices.ts\napi/users.ts\nsrc/auth.test.ts\ntests/login.py\ndocs/auth.md\nopenapi.yaml\ndist/app.js\n' })));
    expect(c).toMatchObject({ impact: [{ symbol: 'verifyToken', changedIn: 'src/auth.ts', usedIn: ['api/invoices.ts', 'api/users.ts'] }] });
  });

  it('caps a long list and says how many there are', () => {
    const many = Array.from({ length: 40 }, (_, i) => `api/route${i}.ts`).join('\n');
    const c = gitChange({}, git(change({ 'git grep -l -w -F -- verifyToken': many }))) as { impact: { usedIn: string[]; total: number }[] };
    expect(c.impact[0]!.usedIn).toHaveLength(15);
    expect(c.impact[0]!.total).toBe(40);
  });

  it('has no impact when nothing else uses it, or git grep finds nothing', () => {
    expect(gitChange({}, git(change({ 'git grep -l -w -F -- verifyToken': 'src/auth.ts\n' })))).not.toHaveProperty('impact');
    expect(gitChange({}, git(change({})))).not.toHaveProperty('impact');
  });
});

describe('gitChange', () => {
  it('a GitHub pull request: files with their size, patches for code only, the PR text and commits as ticket hints', () => {
    const run = git({
      [`git diff --numstat ${R}`]: '20\t2\tsrc/invoices/export.ts\n300\t280\tpnpm-lock.yaml\n0\t15\tsrc/old.ts\n',
      [`git diff --name-status ${R}`]: 'M\tsrc/invoices/export.ts\nM\tpnpm-lock.yaml\nD\tsrc/old.ts\n',
      [`git diff -U2 ${R} -- src/invoices/export.ts`]: '@@ -1 +1 @@\n-old\n+new export',
      'git rev-parse HEAD': 'deadbeef\n',
      'git log --format=%s origin/main..HEAD': 'WEB-12 add the export button\nfix lint\n',
    });
    const event = JSON.stringify({ pull_request: { title: 'Export invoices as PDF (WEB-12)', body: 'Users can export an invoice as a PDF.' } });
    const c = gitChange({ GITHUB_BASE_REF: 'main', GITHUB_HEAD_REF: 'feature/WEB-12-export', GITHUB_EVENT_PATH: '/e.json' }, run, { readFile: () => event });
    expect(c).toEqual({
      summary: 'Users can export an invoice as a PDF.',
      refTexts: ['feature/WEB-12-export', 'Export invoices as PDF (WEB-12)', 'Users can export an invoice as a PDF.', 'WEB-12 add the export button', 'fix lint'],
      files: [
        { path: 'src/invoices/export.ts', status: 'modified', additions: 20, deletions: 2, patch: '@@ -1 +1 @@\n-old\n+new export' },
        { path: 'pnpm-lock.yaml', status: 'modified', additions: 300, deletions: 280 },
        { path: 'src/old.ts', status: 'deleted', additions: 0, deletions: 15 },
      ],
      branch: 'feature/WEB-12-export',
      commit: 'deadbeef',
      title: 'Export invoices as PDF (WEB-12)',
    });
    // The lockfile and the deleted file were never asked for a patch.
    expect(run.calls.filter((k) => k.includes('-U2'))).toEqual([`git diff -U2 ${R} -- src/invoices/export.ts`]);
  });

  it('GitLab: the merge request’s own base and text; a typed summary and ticket come first', () => {
    const base = 'abc123...HEAD';
    const run = git({ [`git diff --numstat ${base}`]: '', [`git diff --name-status ${base}`]: '', 'git rev-parse HEAD': 'c0ffee\n', 'git log --format=%s abc123..HEAD': '' });
    const c = gitChange({ CI_MERGE_REQUEST_DIFF_BASE_SHA: 'abc123', CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: '7-login', CI_MERGE_REQUEST_TITLE: 'Fix login', CI_MERGE_REQUEST_DESCRIPTION: 'Closes #7' }, run, { summary: 'Login works on Safari', ticket: '#7' });
    expect(c).toMatchObject({ summary: 'Login works on Safari', refTexts: ['#7', '7-login', 'Fix login', 'Closes #7'], branch: '7-login', commit: 'c0ffee', title: 'Fix login' });
  });

  it('when git cannot compare (a shallow clone), says how to fix it', () => {
    expect(gitChange({}, git({}))).toEqual({ error: 'git could not compare with origin/main: fetch the full history first (GitHub: actions/checkout with fetch-depth: 0), or pass --base' });
  });
});

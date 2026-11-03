import { describe, expect, it } from 'vitest';
import { baseRef, gitChange, type Run } from './git-change.js';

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

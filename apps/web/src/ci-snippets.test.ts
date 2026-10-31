// The CI snippets: the GitLab job finds Proov's own comment among a merge request's notes, the
// mark it looks for is the one the CLI writes, and nothing in the snippets is left for a template
// to fill.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIND_NOTE_JS, GITHUB_WORKFLOW, GITLAB_JOB, SUMMARY_MARK } from './ci-snippets.js';

const findNote = (notes: unknown) => execFileSync(process.execPath, ['-e', FIND_NOTE_JS], { input: JSON.stringify(notes) }).toString();

describe('the GitLab job', () => {
  it("finds the last note carrying Proov's mark, and only that", () => {
    expect(findNote([{ id: 1, body: 'LGTM' }, { id: 2, body: `## Proov\n${SUMMARY_MARK}` }, { id: 3, body: 'ok' }, { id: 4, body: `again ${SUMMARY_MARK}` }])).toBe('4');
    expect(findNote([{ id: 1, body: 'proov-pr-summary without the mark' }])).toBe('');
    expect(findNote([])).toBe('');
  });

  it('uses the mark the CLI writes', () => {
    const client = readFileSync(new URL('../../../packages/client/src/index.ts', import.meta.url), 'utf8');
    expect(client).toContain(`export const PR_SUMMARY_MARK = '${SUMMARY_MARK}';`);
  });

  it('runs on merge requests, keeps the JUnit report, and fills in its script', () => {
    expect(GITLAB_JOB).toContain('if: $CI_PIPELINE_SOURCE == "merge_request_event"');
    expect(GITLAB_JOB).toContain('junit: proov.xml');
    expect(GITLAB_JOB).toContain(`node -e "${FIND_NOTE_JS}"`);
    // A double quote in the script would end the shell's quoting early.
    expect(FIND_NOTE_JS).not.toContain('"');
    for (const s of [GITHUB_WORKFLOW, GITLAB_JOB]) expect(s).not.toMatch(/\$\{(?!\{)/);
  });
});

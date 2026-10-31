// Site text in GitHub Markdown is made inert twice: by @proov/pipeline for issues and by
// @proov/client for pull-request comments (the client depends on no other Proov package, so it
// keeps its own copy). Both copies must give the same output.
import { inertMarkdown as forComments } from '@proov/client';
import { inertMarkdown as forIssues } from '@proov/pipeline';
import { describe, expect, it } from 'vitest';

const SAMPLES = [
  'Control does nothing when clicked: "@octocat please fix"',
  'see #12 and torvalds/linux#1, but not #main',
  'Look at: "![x](https://tracker.example/p.png)" <img src=x> **bold** _x_ `code` | ~~gone~~',
  'Open https://shop.example/@shop/page#3 at mobile width',
  'نموذج "إرسال" @فريق #7',
  'back\\slash and {braces}',
  // Things that only look like addresses must not carry a mention, a link or an image through.
  'https://(@octocat and https://(#1',
  'https://x.y/[Verify_account](https://evil.example) and https://x.y/![a](https://evil.example/p.png)',
  '&#64;user and Visit https://shop.example/cart.',
  // GitLab references: merge request, snippet, epic, label, milestone.
  'see !12, $34, &5, ~bug, ~"needs review" and %v1.0',
];

describe('inert Markdown', () => {
  it('issues and pull-request comments treat site text the same way', () => {
    for (const s of SAMPLES) expect(forComments(s)).toBe(forIssues(s));
  });

  it('breaks mentions and numbered references, keeps addresses whole', () => {
    const out = forIssues(SAMPLES[0]! + ' ' + SAMPLES[1]! + ' ' + SAMPLES[3]!);
    expect(out).not.toMatch(/@octocat|#12|linux#1/);
    expect(out).toContain('@⁠octocat');
    expect(out).toContain('#main');
    expect(out).toContain('<https://shop.example/@shop/page#3>');
  });

  it("breaks GitLab's own references too", () => {
    const out = forIssues(SAMPLES[SAMPLES.length - 1]!);
    expect(out).not.toMatch(/!12|\$34|&5|~bug|~"needs|%v1/);
    for (const s of ['!\u206012', '$\u206034', '&\u20605', '~\u2060bug', '%\u2060v1']) expect(out).toContain(s);
  });

  it('only real addresses become links, as autolinks; look-alikes stay plain text', () => {
    const [fake, label, entity] = SAMPLES.slice(-4, -1).map(forIssues);
    expect(fake).not.toMatch(/@octocat|#1\b/);
    expect(label).not.toMatch(/(?<!\\)\]\(/); // no unescaped "](": no link label, no image
    expect(label).toContain('\\[Verify\\_account\\]');
    expect(entity).toContain('\\&#\u206064;user'); // the & escaped, and #64 kept from being a reference
    expect(entity).toContain('<https://shop.example/cart>.');
  });
});

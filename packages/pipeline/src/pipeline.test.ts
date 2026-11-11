import { computeVerdict } from '@proov/core';
import { profileSite } from '@proov/profiler';
import { describe, expect, it } from 'vitest';
import { buildChecklist, checksRunOf, computeScores, tooLittleToScore } from './checklist.js';
import { groupCandidates, type ScopedCandidate } from './findings.js';
import { classify, fixedSince, type HistoryBase } from './history.js';

/** A scan where every kind of check ran. */
const RAN = { pages: 3, controls: 4, actionsChecked: 3, entriesReadBack: 1, listsSearched: 1, timesChecked: 2, mediaChecked: 1 };

const base = (o: Partial<ScopedCandidate>): ScopedCandidate => ({
  detector: 'seo',
  ruleId: 'seo-title-missing',
  category: 'seo',
  severity: 'S3',
  oracle: 'standards',
  deterministic: true,
  title: 'Page has no <title>',
  locator: 'head > title',
  pageUrl: 'https://x.com/',
  pageKey: 'p0',
  critical: true,
  viewport: 'desktop',
  browser: 'html',
  locale: 'en',
  ...o,
});

describe('groupCandidates', () => {
  it('groups the same rule + element across pages into one finding with a page count', () => {
    const g = groupCandidates([
      base({ pageUrl: 'https://x.com/', pageKey: 'p0' }),
      base({ pageUrl: 'https://x.com/a', pageKey: 'p1', critical: false }),
      base({ pageUrl: 'https://x.com/b', pageKey: 'p2', critical: false }),
    ]);
    expect(g).toHaveLength(1);
    expect(g[0]!.pageUrls).toHaveLength(3);
    expect(g[0]!.finding.title).toContain('(3 pages)');
    expect(g[0]!.finding.type).toBe('bug');
  });

  it('a problem that needs a visitor setting says so first, and records that language and time zone', () => {
    const g = groupCandidates([
      base({
        ruleId: 'i18n-broken-text-locale',
        category: 'rtl-i18n',
        oracle: 'product',
        title: 'Shows "NaN" to visitors with Saudi Arabic settings',
        locator: 'span#total',
        setup: 'Set the browser language to Arabic (Saudi Arabia), ar-SA, and the time zone to Asia/Riyadh',
        locale: 'ar-SA',
        timezone: 'Asia/Riyadh',
      }),
    ]);
    expect(g[0]!.finding.steps).toEqual(['Set the browser language to Arabic (Saudi Arabia), ar-SA, and the time zone to Asia/Riyadh', 'Open https://x.com/', 'Look at: span#total']);
    expect(g[0]!.finding.env).toMatchObject({ locale: 'ar-SA', timezone: 'Asia/Riyadh' });
    expect(groupCandidates([base({})])[0]!.finding.env).toMatchObject({ locale: 'en', timezone: 'UTC' });
  });

  it('merges the same problem on different elements into one finding that lists the places', () => {
    const t = 'Images must have alternate text';
    const g = groupCandidates([
      base({ ruleId: 'a11y-image-alt', category: 'accessibility', title: t, locator: 'img.hero' }),
      base({ ruleId: 'a11y-image-alt', category: 'accessibility', title: t, locator: 'img.logo', pageUrl: 'https://x.com/a', pageKey: 'p1' }),
    ]);
    expect(g).toHaveLength(1);
    expect(g[0]!.finding.steps.join(' ')).toContain('2 places: img.hero · img.logo');
  });

  it('turns observation candidates into notes', () => {
    const g = groupCandidates([base({ ruleId: 'input-placeholder-only-label', category: 'accessibility', observation: true, title: 'placeholder only' })]);
    expect(g[0]!.finding.type).toBe('observation');
  });

  it('turns weak-oracle candidates into notes, not bugs', () => {
    const g = groupCandidates([base({ ruleId: 'content-placeholder', category: 'content', oracle: 'image', severity: 'S4', title: 'lorem', locator: 'body' })]);
    expect(g[0]!.finding.type).toBe('observation');
  });

  it('downgrades an under-reproduced non-deterministic candidate to needs-review', () => {
    const g = groupCandidates([base({ ruleId: 'ui-dead-click', category: 'functional', oracle: 'purpose', deterministic: false, reproductions: 1, title: 'dead' })]);
    expect(g[0]!.finding.type).toBe('needs-review');
  });

  it('keeps a twice-reproduced dead click as a bug', () => {
    const g = groupCandidates([base({ ruleId: 'ui-dead-click', category: 'functional', oracle: 'purpose', deterministic: false, reproductions: 2, title: 'dead' })]);
    expect(g[0]!.finding.type).toBe('bug');
  });

  it('a finding shown under "Needs review" has low confidence, even from a check that always gives the same answer', () => {
    const g = groupCandidates([base({ ruleId: 'content-placeholder', category: 'content', oracle: 'image', severity: 'S4', title: 'null', locator: 'body', needsReview: true })]);
    expect(g[0]!.finding).toMatchObject({ type: 'needs-review', confidence: 'low' });
    expect(groupCandidates([base({})])[0]!.finding.confidence).toBe('high');
  });

  it('marks axe "incomplete" (needsReview) as needs-review', () => {
    const g = groupCandidates([base({ ruleId: 'a11y-review-color-contrast', category: 'accessibility', needsReview: true, deterministic: false })]);
    expect(g[0]!.finding.type).toBe('needs-review');
  });

  it('sorts most severe first', () => {
    const g = groupCandidates([base({ severity: 'S4', ruleId: 'a', locator: 'a' }), base({ severity: 'S1', ruleId: 'b', locator: 'b', category: 'compromise', oracle: 'world' })]);
    expect(g[0]!.finding.severity).toBe('S1');
  });
});

describe('checklist + verdict', () => {
  const profile = profileSite('<html lang="en"><body>hi</body></html>');
  const facts = { https: true, ssl: { valid: true, daysLeft: 90 }, httpRedirectsToHttps: true, soft404: false, robotsFound: true, robotsDisallowAll: false, sitemapFound: true, favicon: true, aiCrawlersBlocked: [] as string[], llmsTxt: false };

  it('a clean small site is Ready', () => {
    const backend = (apiChecksThatWork: number, homeMissing: boolean) => buildChecklist([], { profile, facts, homeOk: true, browserRan: true, isFile: false, ran: RAN, apiOnly: { https: true, apiChecksThatWork, homeMissing } });
    expect(backend(2, false).map((r) => [r.key, r.state])).toEqual([['api-works', 'passed'], ['https', 'passed']]);
    expect(backend(0, false)[0]).toMatchObject({ key: 'api-works', state: 'not-testable' });
    expect(backend(2, true).at(-1)).toMatchObject({ key: 'home-page', blocking: true, state: 'not-testable' });
    const items = buildChecklist([], { profile, facts, homeOk: true, browserRan: true, isFile: false, ran: RAN });
    expect(computeVerdict(items, []).verdict).toBe('ready');
  });

  it('noindex left on production makes it Not ready (blocking staging leftover)', () => {
    const g = groupCandidates([base({ ruleId: 'golive-noindex', severity: 'S2', oracle: 'claims', title: 'noindex', locator: 'meta' })]);
    const items = buildChecklist(g, { profile, facts, homeOk: true, browserRan: true, isFile: false, ran: RAN });
    expect(items.find((i) => i.key === 'staging-leftovers')?.state).toBe('failed');
    expect(computeVerdict(items, []).verdict).toBe('not-ready');
  });

  it('an e-commerce site caps at Ready with risks (flows not testable without the agent)', () => {
    const shop = profileSite('<html><a href="/cart">Cart</a><script src="https://cdn.shopify.com/x.js"></script></html>');
    const items = buildChecklist([], { profile: shop, facts, homeOk: true, browserRan: true, isFile: false, ran: RAN });
    expect(items.find((i) => i.key === 'business-flows')?.state).toBe('not-testable');
    expect(computeVerdict(items, []).verdict).toBe('ready-with-risks');
  });

  it('a check that never ran is not tested, not passed, and an area with nothing tested has no score', () => {
    const rows = buildChecklist([], { profile, facts, homeOk: true, browserRan: false, isFile: false, ran: { pages: 0, controls: 0, actionsChecked: 0, entriesReadBack: 0, listsSearched: 0, timesChecked: 0, mediaChecked: 0 } });
    const state = (k: string) => rows.find((r) => r.key === k)?.state;
    expect(['compromise', 'seo', 'content', 'ui-controls', 'saved-data', 'media', 'list-search', 'times'].map(state)).toEqual(Array(8).fill('not-testable'));
    expect(rows.find((r) => r.key === 'ui-controls')?.note).toMatch(/verified/);
    // The browser ran and pressed controls, but no list had a search box, no time and no video was shown.
    const quiet = buildChecklist([], { profile, facts, homeOk: true, browserRan: true, isFile: false, ran: { ...RAN, actionsChecked: 0, entriesReadBack: 0, listsSearched: 0, timesChecked: 0, mediaChecked: 0 } });
    expect(['list-search', 'times', 'media', 'ui-actions', 'saved-data'].map((k) => quiet.find((r) => r.key === k)?.note)).toEqual([
      'No page had a list with a search box that Proov could search',
      'No page showed a time that Proov could check',
      'No video or sound file could be looked at',
      'No control was clicked and watched for an error',
      'No saved test entry was read back in this scan',
    ]);
    const s = computeScores([], rows);
    expect([s['SEO'], s['Content'], s['Accessibility']]).toEqual([null, null, null]);
    expect(s['Security']).toBe(100);
    // A backend with no pages is scored on its API.
    const backend = buildChecklist([], { profile, facts, homeOk: false, browserRan: false, isFile: false, ran: RAN, apiOnly: { https: true, apiChecksThatWork: 2, homeMissing: false } });
    expect(computeScores([], backend)['Functional']).toBe(100);
  });

  it('a score speaks for the checks that ran, and there is none when under half of those that apply did', () => {
    const row = (state: 'passed' | 'failed' | 'not-testable' | 'not-applicable') => ({ key: state, label: state, blocking: false, state });
    expect(checksRunOf([row('passed'), row('failed'), row('not-testable'), row('not-applicable')])).toEqual({ checked: 2, of: 3 });
    expect(tooLittleToScore({ checked: 2, of: 4 })).toBeNull();
    expect(tooLittleToScore({ checked: 3, of: 7 })).toMatch(/only 3 of the 7 checks .* too few for a fair score/);
  });
});

describe('scores', () => {
  it('penalises by severity and marks untested areas as null', () => {
    const g = groupCandidates([base({ severity: 'S2', ruleId: 'x', locator: 'x' })]);
    const s = computeScores(g, [
      { key: 'seo', label: 'SEO basics', blocking: false, state: 'failed' },
      { key: 'accessibility', label: 'Accessibility', blocking: false, state: 'not-testable' },
    ]);
    expect(s['SEO']).toBe(80);
    expect(s['Accessibility']).toBeNull();
    expect(s['Arabic / RTL']).toBeNull();
  });
});

describe('history', () => {
  const h: HistoryBase = { previousScanId: 's1', previous: new Map([['a', 'A'], ['b', 'B']]), older: new Set(['c']), previousUrl: new Map() };
  it('classifies new / existing / regressed', () => {
    expect(classify('a', h)).toBe('existing');
    expect(classify('c', h)).toBe('regressed');
    expect(classify('z', h)).toBe('new');
  });
  it('lists what was fixed since the previous scan', () => {
    expect(fixedSince(new Set(['a']), h, () => true)).toEqual([{ fingerprint: 'b', title: 'B' }]);
  });
  it('does not call fixed what this scan never looked at', () => {
    const on = { ...h, previousUrl: new Map([['b', 'https://shop.test/b']]) };
    expect(fixedSince(new Set(['a']), on, (url) => url === 'https://shop.test/b')).toEqual([{ fingerprint: 'b', title: 'B' }]);
    expect(fixedSince(new Set(['a']), on, (url) => url === 'https://shop.test/other')).toEqual([]);
  });
});

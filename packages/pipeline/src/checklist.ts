// Go-live checklist (rulebook § 14, adapted to what can be tested without the AI agent) and
// per-area scores. The verdict itself is computed by @proov/core's computeVerdict.

import type { ChecklistItem, Severity } from '@proov/core';
import type { SiteProfile } from '@proov/profiler';
import type { ChangeCheckResult } from './change.js';
import type { GroupedFinding } from './findings.js';
import type { SiteFacts } from './site-checks.js';

export interface ChecklistRow extends ChecklistItem {
  label: string;
  note?: string;
}

const isBug = (g: GroupedFinding) => g.finding.type === 'bug';
const has = (gs: GroupedFinding[], pred: (g: GroupedFinding) => boolean) => gs.some((g) => isBug(g) && pred(g));
const rule = (r: string | RegExp) => (g: GroupedFinding) => (typeof r === 'string' ? g.ruleId === r : r.test(g.ruleId));

/** What this scan did, so a check that never ran is "not tested", never "passed": the pages it tested, the controls
 *  it pressed (and the clicks it watched for an error), the saved entries it read back, the lists it searched, the
 *  times and media it checked. */
export interface ScanActivity {
  pages: number;
  controls: number;
  actionsChecked: number;
  entriesReadBack: number;
  listsSearched: number;
  timesChecked: number;
  mediaChecked: number;
}

/** How many of the checks that apply to the site ran. */
export interface ChecksRun {
  checked: number;
  of: number;
}

const NO_PAGE = 'No page could be tested';
const NO_BROWSER = 'Needs the browser pass, which did not run';
const NO_CONTROL = 'No control was pressed in this scan: Proov presses them only on sites whose owner is verified';
const checkedRow = (r: ChecklistRow) => r.state === 'passed' || r.state === 'failed';

export function buildChecklist(
  groups: GroupedFinding[],
  ctx: { profile: SiteProfile; facts: SiteFacts | null; homeOk: boolean; browserRan: boolean; isFile: boolean; ran: ScanActivity; localAddress?: boolean; journeys?: ChangeCheckResult[]; apiOnly?: { https: boolean; apiChecksThatWork: number; homeMissing: boolean } },
): ChecklistRow[] {
  // A backend with no pages: the rows about pages say nothing, and its API is what decides.
  if (ctx.apiOnly) {
    return [
      {
        key: 'api-works',
        label: 'The API works as promised',
        blocking: true,
        state: has(groups, rule(/^api-/)) ? 'failed' : ctx.apiOnly.apiChecksThatWork ? 'passed' : 'not-testable',
        ...(ctx.apiOnly.apiChecksThatWork ? {} : { note: 'No API call could be judged in this scan: test a change, or save an API token' }),
      },
      { key: 'https', label: 'HTTPS + valid certificate', blocking: true, state: ctx.apiOnly.https ? 'passed' : 'failed' },
      // Nothing says it is a backend but its API answering: if it should show a website, the website is down.
      ...(ctx.apiOnly.homeMissing ? [{ key: 'home-page', label: 'Key pages load', blocking: true, state: 'not-testable' as const, note: 'The home address shows no page. A backend needs none; a website is down. Save an API token to say this is a backend' }] : []),
    ];
  }
  const { profile, facts } = ctx;
  const rows: ChecklistRow[] = [];
  // A row whose check needed something that did not happen is not tested, and says why.
  const push = (r: ChecklistRow, needs: string | null = null) => rows.push(needs && r.state === 'passed' ? { ...r, state: 'not-testable', note: needs } : r);
  const onPages = ctx.ran.pages ? null : NO_PAGE;
  const inBrowser = ctx.browserRan ? null : NO_BROWSER;
  const pressed = ctx.ran.controls ? null : NO_CONTROL;
  const critical = (pred: (g: GroupedFinding) => boolean) => (g: GroupedFinding) => pred(g) && g.finding.onCriticalFlow;

  push({ key: 'pages-load', label: 'Key pages load', blocking: true, state: ctx.homeOk && !has(groups, critical(rule('link-broken-internal'))) ? 'passed' : 'failed' });

  const needsFlows = profile.signals.hasCart || profile.signals.hasLoginForm || profile.profiles.includes('P3') || profile.profiles.includes('P4');
  // A journey that failed twice and stayed a bug after review fails the row; all of them working passes it.
  const walked = ctx.journeys ?? [];
  const works = walked.filter((j) => j.outcome === 'passed').length;
  const flowsState = has(groups, rule('journey-failed')) ? 'failed' : walked.length && works === walked.length ? 'passed' : 'not-testable';
  push({
    key: 'business-flows',
    label: 'Critical flows complete (login, checkout, forms)',
    blocking: true,
    state: needsFlows || walked.length ? flowsState : 'not-applicable',
    ...(walked.length ? { note: `${works} of ${walked.length} main journey(s) work` } : needsFlows ? { note: 'Needs the AI (Claude key) and a verified site, or a recorded flow' } : {}),
  });
  if (profile.profiles.includes('P3')) {
    push({ key: 'payments', label: 'Payment step works', blocking: true, state: 'not-testable', note: 'Proov stops before paying; paying needs a test site with a payment sandbox' });
  }

  if (ctx.isFile || ctx.localAddress) {
    push({ key: 'https', label: 'HTTPS + valid certificate', blocking: true, state: 'not-applicable' });
  } else {
    const httpsBad = !facts?.https || has(groups, rule(/^golive-ssl-(expired|invalid)$/));
    push({ key: 'https', label: 'HTTPS + valid certificate', blocking: true, state: httpsBad ? 'failed' : 'passed' });
  }

  push({
    key: 'passive-security',
    label: 'No mixed content, insecure forms or unsafe session cookies',
    blocking: true,
    state: has(groups, rule(/^sec-(mixed-content|insecure-form-action|cookie-)/)) ? 'failed' : 'passed',
    ...(ctx.ran.pages && !ctx.browserRan ? { note: 'Mixed content is seen only by the browser pass, which did not run' } : {}),
  }, onPages);
  push({ key: 'compromise', label: 'No signs the site is hacked', blocking: true, state: has(groups, (g) => g.finding.category === 'compromise') ? 'failed' : 'passed' }, onPages);
  push({
    key: 'staging-leftovers',
    label: 'No staging leftovers (noindex, robots block)',
    blocking: true,
    state: has(groups, rule(/^golive-(noindex|robots-disallow-all)$/)) ? 'failed' : 'passed',
  }, onPages);
  push({
    key: 'responsive-critical',
    label: 'Critical pages fit phone screens',
    blocking: true,
    state: has(groups, critical(rule(/^responsive-/))) ? 'failed' : 'passed',
  }, inBrowser);
  if (profile.rtl || profile.locales.includes('ar')) {
    push({
      key: 'rtl-critical',
      label: 'Arabic/RTL correct on critical pages',
      blocking: true,
      state: has(groups, critical(rule(/^(rtl-dir-missing|bidi-unisolated-run)$/))) ? 'failed' : 'passed',
    }, onPages);
  }

  // Non-blocking
  push({ key: 'security-headers', label: 'Security headers', blocking: false, state: has(groups, rule(/^sec-(hsts|csp|nosniff|clickjacking)/)) ? 'failed' : ctx.isFile ? 'not-applicable' : 'passed' }, onPages);
  push({
    key: 'accessibility',
    label: 'Accessibility (WCAG 2.2 AA, automated)',
    blocking: false,
    state: has(groups, (g) => g.finding.category === 'accessibility' && g.finding.severity !== 'S4') ? 'failed' : 'passed',
  }, inBrowser);
  push({ key: 'performance', label: 'Performance (lab)', blocking: false, state: has(groups, rule(/^perf-.*-poor$|^perf-page-heavy$/)) ? 'failed' : 'passed' }, inBrowser);
  push({ key: 'seo', label: 'SEO basics', blocking: false, state: has(groups, (g) => g.finding.category === 'seo') ? 'failed' : 'passed' }, onPages);
  push({ key: 'links', label: 'No broken links', blocking: false, state: has(groups, rule(/^link-broken-/)) ? 'failed' : 'passed' }, facts ? null : 'Links are checked on a live address, and this scan checked none');
  push({ key: 'js-errors', label: 'No JavaScript errors', blocking: false, state: has(groups, rule('js-uncaught-error')) ? 'failed' : 'passed' }, inBrowser);
  push({ key: 'content', label: 'Content clean (no placeholders)', blocking: false, state: groups.some(rule('content-placeholder')) ? 'failed' : 'passed' }, onPages);
  push({ key: 'ui-controls', label: 'Buttons and controls respond', blocking: false, state: has(groups, rule('ui-dead-click')) ? 'failed' : 'passed' }, pressed);
  push({ key: 'layout-overlap', label: 'No text drawn over other text', blocking: false, state: has(groups, rule('layout-text-overlap')) ? 'failed' : 'passed' }, inBrowser);
  push({ key: 'page-usable', label: 'Pages finish loading, scroll, and let Back leave', blocking: false, state: has(groups, rule(/^ui-(stuck-loading|page-wont-scroll|scroll-jumps-back|back-button-trapped)$/)) ? 'failed' : 'passed' }, inBrowser);
  push({ key: 'saved-data', label: 'Saved data reads back as typed', blocking: false, state: has(groups, rule(/^form-saved-/)) ? 'failed' : 'passed' }, ctx.ran.entriesReadBack ? null : 'No saved test entry was read back in this scan');
  push({ key: 'list-search', label: 'Search finds what the list shows', blocking: false, state: has(groups, rule(/^list-search-/)) ? 'failed' : 'passed' }, pressed ?? (ctx.ran.listsSearched ? null : 'No page had a list with a search box that Proov could search'));
  push({ key: 'ui-actions', label: 'Actions finish without errors', blocking: false, state: has(groups, rule('ui-error-after-click')) ? 'failed' : 'passed' }, pressed ?? (ctx.ran.actionsChecked ? null : 'No control was clicked and watched for an error'));
  push({ key: 'media', label: 'Videos and sound files play', blocking: false, state: has(groups, rule(/^media-(wont-play|embed-unavailable)$/)) ? 'failed' : 'passed' }, inBrowser ?? (ctx.ran.mediaChecked ? null : 'No video or sound file could be looked at'));
  push({ key: 'times', label: 'Times shown in the visitor’s or the site’s own time zone', blocking: false, state: has(groups, rule('time-shown-in-utc')) ? 'failed' : 'passed' }, inBrowser ?? (ctx.ran.timesChecked ? null : 'No page showed a time that Proov could check'));
  push({
    key: 'phone-touch',
    label: 'Usable by touch on phones (menu, sliders, keyboard, logins, forms)',
    blocking: false,
    state: has(groups, rule(/^mobile-/)) ? 'failed' : 'passed',
  }, inBrowser);
  return rows;
}

const PENALTY: Record<Severity, number> = { S1: 40, S2: 20, S3: 8, S4: 3 };

/** Each area: the finding categories it is scored on, and the checklist rows that test it (an area none of whose rows
 *  was checked has no score). */
const AREAS: Record<string, { categories: string[]; rows: string[] }> = {
  Functional: {
    categories: ['functional', 'api'],
    rows: ['pages-load', 'business-flows', 'api-works', 'links', 'js-errors', 'ui-controls', 'page-usable', 'saved-data', 'list-search', 'ui-actions', 'media', 'times'],
  },
  Accessibility: { categories: ['accessibility'], rows: ['accessibility'] },
  Performance: { categories: ['performance'], rows: ['performance'] },
  Security: { categories: ['security', 'compromise', 'privacy'], rows: ['https', 'passive-security', 'compromise', 'security-headers'] },
  SEO: { categories: ['seo'], rows: ['seo', 'staging-leftovers'] },
  'Mobile & responsive': { categories: ['responsive'], rows: ['responsive-critical', 'phone-touch'] },
  Content: { categories: ['content', 'visual'], rows: ['content', 'layout-overlap'] },
  'Arabic / RTL': { categories: ['rtl-i18n'], rows: ['rtl-critical'] },
};

/** How many of the checks that apply to the site ran: passed or failed, not "not tested". */
export function checksRunOf(rows: ChecklistRow[]): ChecksRun {
  const applies = rows.filter((r) => r.state !== 'not-applicable');
  return { checked: applies.filter(checkedRow).length, of: applies.length };
}

/** Why a score would not be fair, or null: a score speaks for what was tested, and under half of it is too little. */
export function tooLittleToScore(run: ChecksRun): string | null {
  if (run.checked * 2 >= run.of) return null;
  return `Proov could run only ${run.checked} of the ${run.of} checks that apply to this site, too few for a fair score; the checklist says what was not tested and why.`;
}

/** 0–100 per area; null when none of the area's checks ran (the checklist says which did). */
export function computeScores(groups: GroupedFinding[], checklist: ChecklistRow[]): Record<string, number | null> {
  const checked = new Set(checklist.filter(checkedRow).map((r) => r.key));
  const scores: Record<string, number | null> = {};
  for (const [area, { categories, rows }] of Object.entries(AREAS)) {
    if (!rows.some((k) => checked.has(k))) {
      scores[area] = null;
      continue;
    }
    let p = 0;
    for (const g of groups) {
      if (!categories.includes(g.finding.category)) continue;
      if (g.finding.customerStatus === 'accepted-risk' || g.finding.customerStatus === 'wont-fix') continue;
      const weight = g.finding.type === 'bug' ? 1 : 0.35;
      p += PENALTY[g.finding.severity] * weight * (1 + Math.log2(Math.max(1, g.pageUrls.length)) * 0.5);
    }
    scores[area] = Math.max(0, Math.round(100 - p));
  }
  return scores;
}

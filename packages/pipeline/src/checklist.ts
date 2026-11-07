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

export function buildChecklist(
  groups: GroupedFinding[],
  ctx: { profile: SiteProfile; facts: SiteFacts | null; homeOk: boolean; browserRan: boolean; isFile: boolean; localAddress?: boolean; journeys?: ChangeCheckResult[]; apiOnly?: { https: boolean; apiChecksThatWork: number; homeMissing: boolean } },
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
  const push = (r: ChecklistRow) => rows.push(r);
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
  });
  push({ key: 'compromise', label: 'No signs the site is hacked', blocking: true, state: has(groups, (g) => g.finding.category === 'compromise') ? 'failed' : 'passed' });
  push({
    key: 'staging-leftovers',
    label: 'No staging leftovers (noindex, robots block)',
    blocking: true,
    state: has(groups, rule(/^golive-(noindex|robots-disallow-all)$/)) ? 'failed' : 'passed',
  });
  push({
    key: 'responsive-critical',
    label: 'Critical pages fit phone screens',
    blocking: true,
    state: !ctx.browserRan ? 'not-testable' : has(groups, critical(rule(/^responsive-/))) ? 'failed' : 'passed',
  });
  if (profile.rtl || profile.locales.includes('ar')) {
    push({
      key: 'rtl-critical',
      label: 'Arabic/RTL correct on critical pages',
      blocking: true,
      state: has(groups, critical(rule(/^(rtl-dir-missing|bidi-unisolated-run)$/))) ? 'failed' : 'passed',
    });
  }

  // Non-blocking
  push({ key: 'security-headers', label: 'Security headers', blocking: false, state: has(groups, rule(/^sec-(hsts|csp|nosniff|clickjacking)/)) ? 'failed' : ctx.isFile ? 'not-applicable' : 'passed' });
  push({
    key: 'accessibility',
    label: 'Accessibility (WCAG 2.2 AA, automated)',
    blocking: false,
    state: !ctx.browserRan ? 'not-testable' : has(groups, (g) => g.finding.category === 'accessibility' && g.finding.severity !== 'S4') ? 'failed' : 'passed',
  });
  push({ key: 'performance', label: 'Performance (lab)', blocking: false, state: !ctx.browserRan ? 'not-testable' : has(groups, rule(/^perf-.*-poor$|^perf-page-heavy$/)) ? 'failed' : 'passed' });
  push({ key: 'seo', label: 'SEO basics', blocking: false, state: has(groups, (g) => g.finding.category === 'seo') ? 'failed' : 'passed' });
  push({ key: 'links', label: 'No broken links', blocking: false, state: has(groups, rule(/^link-broken-/)) ? 'failed' : 'passed' });
  push({ key: 'js-errors', label: 'No JavaScript errors', blocking: false, state: !ctx.browserRan ? 'not-testable' : has(groups, rule('js-uncaught-error')) ? 'failed' : 'passed' });
  push({ key: 'content', label: 'Content clean (no placeholders)', blocking: false, state: groups.some(rule('content-placeholder')) ? 'failed' : 'passed' });
  push({ key: 'ui-controls', label: 'Buttons and controls respond', blocking: false, state: has(groups, rule('ui-dead-click')) ? 'failed' : 'passed' });
  push({ key: 'layout-overlap', label: 'No text drawn over other text', blocking: false, state: !ctx.browserRan ? 'not-testable' : has(groups, rule('layout-text-overlap')) ? 'failed' : 'passed' });
  push({ key: 'page-usable', label: 'Pages finish loading, scroll, and let Back leave', blocking: false, state: !ctx.browserRan ? 'not-testable' : has(groups, rule(/^ui-(stuck-loading|page-wont-scroll|scroll-jumps-back|back-button-trapped)$/)) ? 'failed' : 'passed' });
  push({ key: 'saved-data', label: 'Saved data reads back as typed', blocking: false, state: has(groups, rule(/^form-saved-/)) ? 'failed' : 'passed' });
  push({ key: 'list-search', label: 'Search finds what the list shows', blocking: false, state: has(groups, rule(/^list-search-/)) ? 'failed' : 'passed' });
  push({ key: 'ui-actions', label: 'Actions finish without errors', blocking: false, state: has(groups, rule('ui-error-after-click')) ? 'failed' : 'passed' });
  push({ key: 'media', label: 'Videos and sound files play', blocking: false, state: has(groups, rule(/^media-(wont-play|embed-unavailable)$/)) ? 'failed' : 'passed' });
  push({ key: 'times', label: 'Times shown in the visitor’s or the site’s own time zone', blocking: false, state: !ctx.browserRan ? 'not-testable' : has(groups, rule('time-shown-in-utc')) ? 'failed' : 'passed' });
  push({
    key: 'phone-touch',
    label: 'Usable by touch on phones (menu, sliders, keyboard, logins, forms)',
    blocking: false,
    state: !ctx.browserRan ? 'not-testable' : has(groups, rule(/^mobile-/)) ? 'failed' : 'passed',
  });
  return rows;
}

const PENALTY: Record<Severity, number> = { S1: 40, S2: 20, S3: 8, S4: 3 };

export const AREAS: Record<string, string[]> = {
  Functional: ['functional', 'api'],
  Accessibility: ['accessibility'],
  Performance: ['performance'],
  Security: ['security', 'compromise', 'privacy'],
  SEO: ['seo'],
  'Mobile & responsive': ['responsive'],
  Content: ['content', 'visual'],
  'Arabic / RTL': ['rtl-i18n'],
};

/** 0–100 per area; null when the area was not tested. */
export function computeScores(groups: GroupedFinding[], tested: { browserRan: boolean; rtl: boolean }): Record<string, number | null> {
  const scores: Record<string, number | null> = {};
  for (const [area, cats] of Object.entries(AREAS)) {
    if (!tested.browserRan && (area === 'Accessibility' || area === 'Performance')) {
      scores[area] = null;
      continue;
    }
    if (area === 'Arabic / RTL' && !tested.rtl) {
      scores[area] = null;
      continue;
    }
    let p = 0;
    for (const g of groups) {
      if (!cats.includes(g.finding.category)) continue;
      if (g.finding.customerStatus === 'accepted-risk' || g.finding.customerStatus === 'wont-fix') continue;
      const weight = g.finding.type === 'bug' ? 1 : 0.35;
      p += PENALTY[g.finding.severity] * weight * (1 + Math.log2(Math.max(1, g.pageUrls.length)) * 0.5);
    }
    scores[area] = Math.max(0, Math.round(100 - p));
  }
  return scores;
}

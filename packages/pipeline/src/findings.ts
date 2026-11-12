// Candidate -> Finding: validation, grouping across pages, reproduction rules.

import {
  isPublishableAsBug,
  ORACLE_STRENGTH,
  validateFinding,
  type Finding,
  type FindingType,
  type Severity,
} from '@proov/core';
import type { DetectorCandidate } from '@proov/detectors';
import { fixHintFor } from './fix-hints.js';
import type { ReviewReason } from './lessons.js';

export interface ScopedCandidate extends DetectorCandidate {
  pageUrl: string;
  pageKey: string; // stable key of the page within this scan
  critical: boolean;
  viewport: string; // where it was seen
  browser: string; // 'chromium' | 'html'
  locale: string;
  /** Seen while logged in as this saved test account (undefined = as a visitor). */
  role?: string;
}

export interface GroupedFinding {
  finding: Finding;
  ruleId: string;
  /** Moved to "Needs review" by a "not a bug here" lesson (lessons.ts). */
  reviewReason?: ReviewReason;
  pageKeys: string[];
  pageUrls: string[];
  shot?: Uint8Array;
}

const SEV_ORDER: Severity[] = ['S1', 'S2', 'S3', 'S4'];
const worst = (a: Severity, b: Severity): Severity => (SEV_ORDER.indexOf(a) <= SEV_ORDER.indexOf(b) ? a : b);

/** Group key: same rule + same problem statement = one issue, wherever it occurs. Titles carry
 *  what makes an issue distinct (the broken URL, the field name, the measured width), so
 *  "missing alt text" on five images is one finding listing five places, not five findings. */
export function groupKey(c: DetectorCandidate): string {
  return `${c.ruleId}|${c.title.replace(/\s+/g, ' ').trim()}`;
}

function typeFor(c: DetectorCandidate): FindingType {
  if (c.needsReview) return 'needs-review';
  if (c.observation) return 'observation';
  if (isPublishableAsBug(c.oracle)) return 'bug';
  return ORACLE_STRENGTH[c.oracle] === 'weak' && c.category === 'content' ? 'observation' : 'suggestion';
}

const BROWSER_LABEL: Record<string, string> = { chromium: 'Chrome', webkit: 'Safari (WebKit)', firefox: 'Firefox' };

/** "Seen only in Safari (WebKit)" / "Seen in Chrome and Firefox" — when another engine than
 *  Chrome took part (HTML-only checks are engine-free and not counted). */
function browsersStep(browsers: string[]): string[] {
  const seen = [...new Set(browsers.filter((b) => BROWSER_LABEL[b]))];
  if (!seen.some((b) => b !== 'chromium')) return [];
  const names = seen.map((b) => BROWSER_LABEL[b]!);
  return [seen.includes('chromium') ? `Seen in ${names.join(' and ')}` : `Seen only in ${names.join(' and ')}, not in Chrome`];
}

export function groupCandidates(cands: ScopedCandidate[], now = new Date()): GroupedFinding[] {
  const groups = new Map<string, ScopedCandidate[]>();
  for (const c of cands) {
    const k = groupKey(c);
    const g = groups.get(k);
    if (g) g.push(c);
    else groups.set(k, [c]);
  }

  const out: GroupedFinding[] = [];
  let i = 0;
  for (const [key, list] of groups) {
    // Representative: prefer a critical page, then one with a screenshot.
    const rep = list.find((c) => c.critical && c.shot) ?? list.find((c) => c.shot) ?? list.find((c) => c.critical) ?? list[0]!;
    const severity = list.reduce<Severity>((s, c) => worst(s, c.severity), rep.severity);
    const pageUrls = [...new Set(list.map((c) => c.pageUrl))];
    const pageKeys = [...new Set(list.map((c) => c.pageKey))];
    const affected = pageUrls.length;

    let type = typeFor(rep);
    const reproductions = Math.max(...list.map((c) => c.reproductions ?? 1), rep.deterministic ? 1 : 0);
    const locators = [...new Set(list.map((c) => c.locator).filter((l) => l && l !== 'page'))];
    const steps = [
      ...(rep.setup ? [rep.setup] : []),
      ...(rep.role ? [`Log in as the "${rep.role}" test account`] : []),
      `Open ${rep.pageUrl}${rep.viewport && rep.viewport !== 'desktop' ? ` at ${rep.viewport} width` : ''}`,
      rep.locator && rep.locator !== 'page' ? `Look at: ${rep.locator}` : 'Inspect the page',
      ...(locators.length > 1 ? [`${locators.length} places: ${locators.slice(0, 8).join(' · ')}${locators.length > 8 ? ' …' : ''}`] : []),
      ...(affected > 1 ? [`Same issue on ${affected} pages, e.g. ${pageUrls.slice(1, 4).join(', ')}`] : []),
      ...(list.some((c) => c.role !== rep.role) ? [`Seen ${[...new Set(list.map((c) => (c.role ? `logged in as "${c.role}"` : 'as a visitor')))].join(' and ')}`] : []),
      ...browsersStep(list.map((c) => c.browser)),
    ];

    const build = (t: FindingType): Finding => ({
      id: `f_${i}`,
      fingerprint: key,
      type: t,
      title: affected > 1 ? `${rep.title} (${affected} pages)` : rep.title,
      url: rep.pageUrl,
      category: rep.category,
      severity,
      confidence: t === 'needs-review' ? 'low' : rep.deterministic ? 'high' : 'medium',
      oracle: rep.oracle,
      owner: rep.owner ?? 'site',
      onCriticalFlow: list.some((c) => c.critical),
      env: {
        browser: rep.browser,
        browserVersion: rep.browser === 'chromium' ? 'headless' : 'n/a',
        viewport: rep.viewport || 'n/a',
        locale: rep.locale,
        timezone: rep.timezone ?? 'UTC',
        egressCountry: 'local',
        timestamp: now.toISOString(),
      },
      steps,
      expected: 'Conforms to the rule',
      actual: rep.detail ? `${rep.title}\n${rep.detail}` : rep.title,
      reproductions,
      evidence: rep.shot ? [{ type: 'screenshot', ref: 'element' }] : [{ type: 'dom', ref: rep.locator || 'page' }],
      fixHint: fixHintFor(rep.ruleId),
      historyStatus: 'new',
      customerStatus: 'open',
      deterministic: rep.deterministic,
    });

    let finding = build(type);
    let errors = validateFinding(finding);
    if (errors.some((e) => e.code === 'insufficient-reproductions' || e.code === 'weak-oracle-bug')) {
      type = 'needs-review'; // not proven enough to be a bug — shown honestly under "Needs review"
      finding = build(type);
      errors = validateFinding(finding);
    }
    if (errors.length) continue; // malformed — never reaches a report
    out.push({ finding, ruleId: rep.ruleId, pageKeys, pageUrls, ...(rep.shot ? { shot: rep.shot } : {}) });
    i++;
  }

  // Most severe first, then most pages affected.
  return out.sort(
    (a, b) =>
      SEV_ORDER.indexOf(a.finding.severity) - SEV_ORDER.indexOf(b.finding.severity) || b.pageUrls.length - a.pageUrls.length,
  );
}

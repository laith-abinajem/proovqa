// Accessibility detector — runs axe-core (WCAG 2.0/2.1/2.2 A+AA, target-size enabled) in the
// page. `violations` become findings; `incomplete` is "needs review", never a confirmed bug.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';

const require = createRequire(import.meta.url);
const AXE_SOURCE = readFileSync(require.resolve('axe-core'), 'utf8');

const IMPACT_SEVERITY: Record<string, DetectorCandidate['severity']> = {
  critical: 'S2',
  serious: 'S3',
  moderate: 'S4',
  minor: 'S4',
};

const runAxeInPage = inPage(async () => {
  // @ts-expect-error axe is injected by runAxe before this runs
  return await axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    rules: { 'target-size': { enabled: true } },
  });
});

const contrastInPage = inPage(async () => {
  const w = window as unknown as { axe: { run: (ctx: Document, opts: unknown) => Promise<{ violations: { nodes: { target: string[] }[] }[] }> } };
  const r = await w.axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] } });
  return r.violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')));
});

/** Every element that fails WCAG colour contrast (its selector), for comparing two looks of
 *  the same page (light and dark). */
export async function contrastFailures(page: Page): Promise<string[]> {
  await page.evaluate(AXE_SOURCE);
  return page.evaluate(contrastInPage);
}

export async function runAxe(page: Page): Promise<DetectorCandidate[]> {
  await page.evaluate(AXE_SOURCE);
  const results = (await page.evaluate(runAxeInPage)) as { violations: AxeResult[]; incomplete: AxeResult[] };

  const out: DetectorCandidate[] = [];
  // Rules our own detectors already cover (avoid reporting the same issue twice).
  const DUPLICATES = new Set(['document-title']);
  for (const v of results.violations) {
    if (DUPLICATES.has(v.id)) continue;
    out.push({
      detector: 'axe',
      ruleId: `a11y-${v.id}`,
      category: 'accessibility',
      severity: IMPACT_SEVERITY[v.impact ?? 'minor'] ?? 'S4',
      oracle: 'standards',
      deterministic: true,
      title: v.help,
      locator: v.nodes[0]?.target?.join(' ') ?? 'document',
      detail: v.helpUrl,
    });
  }
  for (const v of results.incomplete) {
    out.push({
      detector: 'axe',
      ruleId: `a11y-review-${v.id}`,
      category: 'accessibility',
      severity: 'S4',
      oracle: 'standards',
      deterministic: false,
      needsReview: true, // axe could not decide — never a confirmed bug
      title: `Needs review: ${v.help}`,
      locator: v.nodes[0]?.target?.join(' ') ?? 'document',
      detail: v.helpUrl,
    });
  }
  return out;
}

interface AxeResult {
  id: string;
  impact: string | null;
  help: string;
  helpUrl: string;
  nodes: { target: string[] }[];
}

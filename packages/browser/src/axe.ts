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

/** Which axe targets are a box with no label markup at all (none the HTML rule input-no-label reads, nor a placeholder).
 *  That rule names each such box itself; a target in a shadow root or a frame (more than a plain selector) is never one. */
const bareBoxes = inPage((targets: (string | null)[]): boolean[] =>
  targets.map((t) => {
    const el = t ? document.querySelector(t) : null;
    if (!(el instanceof HTMLInputElement)) return false;
    const id = el.getAttribute('id');
    const has = (name: string) => !!el.getAttribute(name)?.trim();
    const labelFor = !!id && !!document.querySelector(`label[for="${CSS.escape(id)}"]`);
    return !el.closest('label') && !labelFor && !has('aria-label') && !has('aria-labelledby') && !has('title') && !has('placeholder');
  }),
);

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

/** What opens over a page: a dialog, a menu, a list of options. */
export const OVERLAY_SELECTORS = ['[role="dialog"]', '[role="alertdialog"]', '[role="menu"]', '[role="listbox"]', 'dialog[open]'];

const runAxeWithinInPage = inPage(async (selectors: string[]) => {
  const include = selectors.filter((s) => document.querySelector(s)).map((s) => [s]);
  if (!include.length) return { violations: [], incomplete: [] };
  // @ts-expect-error axe is injected by runAxeWithin before this runs
  return await axe.run({ include }, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    rules: { 'target-size': { enabled: true } },
  });
});

/** WCAG violations inside what is open over the page (`selectors`), not the page behind it, which its own pass checks.
 *  Only violations: what axe could not decide inside a menu is not worth a reviewer's time. */
export async function runAxeWithin(page: Page, selectors: string[]): Promise<DetectorCandidate[]> {
  await page.evaluate(AXE_SOURCE);
  const results = (await page.evaluate(runAxeWithinInPage, selectors)) as { violations: AxeResult[]; incomplete: AxeResult[] };
  return candidatesFrom(page, { violations: results.violations, incomplete: [] });
}

export async function runAxe(page: Page): Promise<DetectorCandidate[]> {
  await page.evaluate(AXE_SOURCE);
  const results = (await page.evaluate(runAxeInPage)) as { violations: AxeResult[]; incomplete: AxeResult[] };
  return candidatesFrom(page, results);
}

async function candidatesFrom(page: Page, results: { violations: AxeResult[]; incomplete: AxeResult[] }): Promise<DetectorCandidate[]> {
  const out: DetectorCandidate[] = [];
  // Rules our own detectors already cover (avoid reporting the same issue twice).
  const DUPLICATES = new Set(['document-title']);
  for (const v of results.violations) {
    if (DUPLICATES.has(v.id)) continue;
    const nodes = v.id === 'label' ? await withoutBareBoxes(page, v.nodes) : v.nodes;
    if (!nodes.length) continue;
    out.push({
      detector: 'axe',
      ruleId: `a11y-${v.id}`,
      category: 'accessibility',
      severity: IMPACT_SEVERITY[v.impact ?? 'minor'] ?? 'S4',
      oracle: 'standards',
      deterministic: true,
      title: v.help,
      locator: nodes[0]?.target?.join(' ') ?? 'document',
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

/** axe's unlabelled fields less the bare boxes, which the HTML rule reports one by one with their names. */
async function withoutBareBoxes(page: Page, nodes: AxeNode[]): Promise<AxeNode[]> {
  const plain = nodes.map((n) => (n.target.length === 1 && typeof n.target[0] === 'string' ? n.target[0] : null));
  const bare = await page.evaluate(bareBoxes, plain);
  return nodes.filter((_, i) => !bare[i]);
}

interface AxeNode {
  target: (string | string[])[];
}

interface AxeResult {
  id: string;
  impact: string | null;
  help: string;
  helpUrl: string;
  nodes: AxeNode[];
}

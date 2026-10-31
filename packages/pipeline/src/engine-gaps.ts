// Controls Chrome shows that another engine does not (scan step 4b): the visible buttons, links
// and fields of a key page, by label, in Chrome and in Safari's engine or Firefox at the same
// size (browser controls.ts). Several missing, or every one, is a page that works in Chrome and
// not there. Reported for review: a site may serve another engine (Safari as an iPhone) other
// content on purpose.

import type { DetectorCandidate } from '@proov/detectors';

/** At least this many missing, and at least this share of what Chrome shows. */
export const GAP = { min: 3, share: 0.25 };

const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** Labels Chrome shows that the other engine does not, or [] when the gap is too small to say. */
export function missingIn(chrome: string[] | undefined, other: string[] | undefined): string[] {
  if (!chrome?.length || !other) return [];
  const there = new Set(other.map(norm));
  const missing = chrome.filter((l) => !there.has(norm(l)));
  return missing.length >= GAP.min && missing.length >= chrome.length * GAP.share ? missing : [];
}

export function engineGapFinding(engineName: string, viewport: string, chrome: string[], missing: string[]): DetectorCandidate {
  const shown = missing.slice(0, 6).map((l) => `"${l}"`).join(', ');
  return {
    detector: 'engines',
    ruleId: 'engine-controls-missing',
    category: 'functional',
    severity: 'S2',
    oracle: 'product',
    deterministic: false,
    needsReview: true,
    title: `Buttons and links Chrome shows are missing in ${engineName}`,
    locator: 'page',
    viewport,
    detail: `${missing.length} of the ${chrome.length} buttons, links and fields Chrome shows at the same size are not shown in ${engineName}: ${shown}${missing.length > 6 ? ', …' : ''}.`,
  };
}

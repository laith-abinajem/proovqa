// The go-live / health verdict — computed by pure code, never by a model.
// This is the single source of truth for the verdict rules (03-rulebook § 14).

import type { CheckState, Severity, Verdict } from './enums.js';

export interface ChecklistItem {
  key: string;
  blocking: boolean;
  state: CheckState; // passed | failed | not-testable | not-applicable
}

export interface VerdictFinding {
  severity: Severity;
  owner: 'site' | 'platform' | 'third-party';
  onCriticalFlow: boolean;
  customerStatus: 'open' | 'disputed' | 'accepted-risk' | 'wont-fix';
}

export interface VerdictResult {
  verdict: Verdict;
  reasons: string[]; // why it landed where it did (for the report)
  notTestable: string[]; // blocking items we could not test (cap the verdict)
}

// A finding counts against the verdict only when it is the customer's to fix and still open.
function blocks(f: VerdictFinding): boolean {
  if (f.owner !== 'site') return false; // platform / third-party don't block the merchant
  if (f.customerStatus === 'accepted-risk' || f.customerStatus === 'wont-fix') return false;
  return true;
}

/**
 * Verdict rules (single source):
 *  - Not ready: any open S1 (site-owned), OR any blocking item failed.
 *  - Ready: no open S1, no open S2 on a critical flow, every blocking item passed.
 *  - Ready with risks: otherwise (no S1, no blocking failure, but S2-off-critical,
 *    a blocking item not-testable, accepted risks, or non-blocking failures exist).
 * "not-testable" never counts as a pass — it caps the verdict at ready-with-risks.
 */
export function computeVerdict(
  items: ChecklistItem[],
  findings: VerdictFinding[],
): VerdictResult {
  const reasons: string[] = [];

  const openBlocking = findings.filter(blocks);
  const openS1 = openBlocking.filter((f) => f.severity === 'S1');
  const openS2Critical = openBlocking.filter((f) => f.severity === 'S2' && f.onCriticalFlow);
  const openS2NonCritical = openBlocking.filter((f) => f.severity === 'S2' && !f.onCriticalFlow);

  const failedBlocking = items.filter((i) => i.blocking && i.state === 'failed');
  const failedNonBlocking = items.filter((i) => !i.blocking && i.state === 'failed');
  const notTestableBlocking = items.filter((i) => i.blocking && i.state === 'not-testable');

  // --- Not ready ---
  if (openS1.length > 0) reasons.push(`${openS1.length} open S1 blocker(s).`);
  for (const i of failedBlocking) reasons.push(`Blocking check failed: ${i.key}.`);
  if (openS1.length > 0 || failedBlocking.length > 0) {
    return { verdict: 'not-ready', reasons, notTestable: notTestableBlocking.map((i) => i.key) };
  }

  // --- Ready with risks ---
  if (openS2Critical.length > 0) reasons.push(`${openS2Critical.length} open S2 on a critical flow.`);
  if (openS2NonCritical.length > 0) reasons.push(`${openS2NonCritical.length} open S2 off critical flows.`);
  for (const i of notTestableBlocking) reasons.push(`Blocking check not testable: ${i.key}.`);
  for (const i of failedNonBlocking) reasons.push(`Non-blocking check failed: ${i.key}.`);
  const acceptedRisks = findings.filter((f) => f.owner === 'site' && f.customerStatus === 'accepted-risk');
  if (acceptedRisks.length > 0) reasons.push(`${acceptedRisks.length} accepted risk(s).`);

  const hasRisks =
    openS2Critical.length > 0 ||
    openS2NonCritical.length > 0 ||
    notTestableBlocking.length > 0 ||
    failedNonBlocking.length > 0 ||
    acceptedRisks.length > 0;

  if (hasRisks) {
    return { verdict: 'ready-with-risks', reasons, notTestable: notTestableBlocking.map((i) => i.key) };
  }

  // --- Ready ---
  reasons.push('No open S1/S2 on the customer side; all blocking checks passed.');
  return { verdict: 'ready', reasons, notTestable: [] };
}

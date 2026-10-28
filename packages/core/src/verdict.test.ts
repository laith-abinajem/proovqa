import { describe, expect, it } from 'vitest';
import { computeVerdict, type ChecklistItem, type VerdictFinding } from './verdict.js';

// A fully clean checklist (no failures of any kind).
const clean: ChecklistItem[] = [
  { key: 'business-flows', blocking: true, state: 'passed' },
  { key: 'payments', blocking: true, state: 'passed' },
  { key: 'accessibility', blocking: false, state: 'passed' },
];
// Same, but with a non-blocking failure.
const passing: ChecklistItem[] = [
  { key: 'business-flows', blocking: true, state: 'passed' },
  { key: 'payments', blocking: true, state: 'passed' },
  { key: 'accessibility', blocking: false, state: 'failed' },
];

function finding(o: Partial<VerdictFinding> = {}): VerdictFinding {
  return { severity: 'S3', owner: 'site', onCriticalFlow: false, customerStatus: 'open', ...o };
}

describe('computeVerdict', () => {
  it('is ready only when the checklist is fully clean', () => {
    expect(computeVerdict(clean, []).verdict).toBe('ready');
  });

  it('is ready-with-risks when a non-blocking check fails', () => {
    const r = computeVerdict(passing, [finding({ severity: 'S3' })]);
    expect(r.verdict).toBe('ready-with-risks');
  });

  it('is not-ready on an open S1', () => {
    const r = computeVerdict(passing, [finding({ severity: 'S1', onCriticalFlow: true })]);
    expect(r.verdict).toBe('not-ready');
  });

  it('is not-ready when a blocking check failed', () => {
    const items: ChecklistItem[] = [{ key: 'payments', blocking: true, state: 'failed' }];
    expect(computeVerdict(items, []).verdict).toBe('not-ready');
  });

  it('is ready-with-risks on an open S2 on a critical flow', () => {
    const r = computeVerdict(passing, [finding({ severity: 'S2', onCriticalFlow: true })]);
    expect(r.verdict).toBe('ready-with-risks');
  });

  it('caps at ready-with-risks when a blocking item is not-testable', () => {
    const items: ChecklistItem[] = [{ key: 'payments', blocking: true, state: 'not-testable' }];
    expect(computeVerdict(items, []).verdict).toBe('ready-with-risks');
  });

  it('does not let a platform-owned S1 block the verdict', () => {
    const r = computeVerdict(clean, [finding({ severity: 'S1', owner: 'platform', onCriticalFlow: true })]);
    expect(r.verdict).toBe('ready');
  });

  it('treats an accepted-risk S1 as not blocking, but notes a risk', () => {
    const r = computeVerdict(passing, [
      finding({ severity: 'S1', customerStatus: 'accepted-risk', onCriticalFlow: true }),
    ]);
    expect(r.verdict).toBe('ready-with-risks');
  });
});

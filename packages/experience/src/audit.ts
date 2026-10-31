// Checking the reader (02 § Experience library): every batch of labels — today an AI agent's,
// later a model's — gets a random sample checked by a person, and the batch is used only when the
// share it got right is high enough with confidence: the lower end of the Wilson interval (95%)
// must reach the bar. A small sample that happens to be all right does not pass on luck. AI-free.

import { createHash } from 'node:crypto';

/** Labels checked per batch, and the share right the batch must prove. */
export const AUDIT = { sample: 200, bar: 0.85 };

/** The same `size` ids every time for the same batch and seed: a person's check can be repeated. */
export function auditSample(ids: string[], size = AUDIT.sample, seed = 'proov'): string[] {
  const score = (id: string) => createHash('sha1').update(`${seed}:${id}`).digest().readUInt32BE(0);
  return [...ids].sort((a, b) => score(a) - score(b)).slice(0, size);
}

/** Lower end of the 95% Wilson interval for `right` of `n`. */
export function wilsonLow(right: number, n: number, z = 1.96): number {
  if (n === 0) return 0;
  const p = right / n;
  const centre = p + (z * z) / (2 * n);
  const spread = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return (centre - spread) / (1 + (z * z) / n);
}

export interface AuditVerdict {
  checked: number;
  right: number;
  /** At least this share right, with 95% confidence. */
  atLeast: number;
  accepted: boolean;
}

/** A person's checks of a sample: is the batch good enough to learn from? */
export function judgeBatch(checks: boolean[], bar = AUDIT.bar): AuditVerdict {
  const right = checks.filter(Boolean).length;
  const atLeast = wilsonLow(right, checks.length);
  return { checked: checks.length, right, atLeast: Math.round(atLeast * 1000) / 1000, accepted: atLeast >= bar };
}

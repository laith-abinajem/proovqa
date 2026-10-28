// The Finding schema and validator — the first "rule enforced in code".
// A finding that breaks a rule is rejected at write time, so it can never reach a report.

import { z } from 'zod';
import {
  CATEGORIES,
  CONFIDENCES,
  CUSTOMER_STATUSES,
  FINDING_OWNERS,
  FINDING_TYPES,
  HISTORY_STATUSES,
  MIN_REPRODUCTIONS,
  ORACLE_STRENGTH,
  ORACLES,
  SEVERITIES,
} from './enums.js';

export const EnvironmentContextSchema = z.object({
  browser: z.string().min(1),
  browserVersion: z.string().min(1),
  viewport: z.string().min(1), // e.g. "390x844"
  locale: z.string().min(1), // e.g. "ar", "en"
  timezone: z.string().min(1),
  role: z.string().min(1).optional(),
  egressCountry: z.string().min(1),
  timestamp: z.string().datetime(),
});

export const EvidenceSchema = z.object({
  type: z.enum(['video', 'trace', 'har', 'screenshot', 'dom', 'curl', 'network']),
  ref: z.string().min(1), // object-store key or inline reference
});

export const FindingSchema = z.object({
  id: z.string().min(1),
  fingerprint: z.string().min(1),
  type: z.enum(FINDING_TYPES),
  title: z.string().min(3), // symptom + location
  url: z.string().min(1),
  category: z.enum(CATEGORIES),
  severity: z.enum(SEVERITIES),
  confidence: z.enum(CONFIDENCES),
  oracle: z.enum(ORACLES),
  owner: z.enum(FINDING_OWNERS),
  onCriticalFlow: z.boolean(),
  env: EnvironmentContextSchema,
  steps: z.array(z.string().min(1)).min(1), // numbered minimal repro steps
  expected: z.string().min(1),
  actual: z.string().min(1),
  reproductions: z.number().int().min(0),
  evidence: z.array(EvidenceSchema),
  fixHint: z.string().min(1), // one-line generic fix hint
  historyStatus: z.enum(HISTORY_STATUSES).default('new'),
  customerStatus: z.enum(CUSTOMER_STATUSES).default('open'),
  // A detector finding (axe, 404, header) has a code oracle and skips agent reproduction.
  deterministic: z.boolean().default(false),
});

export type Finding = z.infer<typeof FindingSchema>;

export interface ValidationError {
  code: string;
  message: string;
}

/**
 * Validate a finding against the rulebook's hard rules (enforced in code, not prompts):
 *  - weak-oracle items can never be a `bug`
 *  - a `bug` needs enough fresh-context reproductions for its severity
 *  - a `bug` needs at least one piece of evidence
 * Returns [] when the finding is allowed to be written.
 */
export function validateFinding(input: unknown): ValidationError[] {
  const parsed = FindingSchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues.map((i) => ({
      code: 'schema',
      message: `${i.path.join('.') || '(root)'}: ${i.message}`,
    }));
  }
  const f = parsed.data;
  const errors: ValidationError[] = [];

  if (f.type === 'bug') {
    // Weak oracle ⇒ cannot be a bug.
    if (ORACLE_STRENGTH[f.oracle] === 'weak') {
      errors.push({
        code: 'weak-oracle-bug',
        message: `A '${f.oracle}' (weak) oracle cannot support a bug; publish as observation or suggestion.`,
      });
    }
    // Enough reproductions for the severity — unless it is a deterministic detector finding,
    // whose oracle is a standard/code check (still reproduced once).
    const need = f.deterministic ? 1 : MIN_REPRODUCTIONS[f.severity];
    if (f.reproductions < need) {
      errors.push({
        code: 'insufficient-reproductions',
        message: `Severity ${f.severity} bug needs ${need} reproduction(s), got ${f.reproductions}.`,
      });
    }
    // A bug must carry evidence.
    if (f.evidence.length === 0) {
      errors.push({ code: 'no-evidence', message: 'A bug must include at least one piece of evidence.' });
    }
  }

  return errors;
}

export function isPublishableAsBug(oracle: Finding['oracle']): boolean {
  return ORACLE_STRENGTH[oracle] !== 'weak';
}

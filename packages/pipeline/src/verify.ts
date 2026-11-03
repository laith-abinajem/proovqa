// AI verification (02 § pipeline step 9): a stronger model confirms a reported bug; a confident
// "not a bug" is demoted to needs-review (never deleted). Deterministic findings and errors are left as bugs.

import type { GroupedFinding } from './findings.js';
import type { ModelGateway } from './triage.js';

export interface VerifyResult {
  verified: number;
  demoted: number;
}

const SYSTEM =
  'You independently verify whether a reported website finding is a real, reproducible, user-facing bug worth reporting. Be strict but fair. Reply with ONE line of JSON and nothing else: {"verdict":"confirmed"|"not-a-bug"|"unsure","reason":"<=20 words"}. confirmed = clearly a real bug; not-a-bug = expected behaviour or not a user-facing defect; unsure = cannot tell.';

// A conservative over-estimate for the strong tier so the budget guard reserves enough.
const ESTIMATE = { inputTokens: 700, outputTokens: 60, usd: 0.0018 };
const STOP = new Set(['AiOffError', 'BudgetGuardError', 'AllowanceExceededError']);

function promptFor(g: GroupedFinding): string {
  const f = g.finding;
  return [
    `Title: ${f.title}`,
    `Area: ${f.category}`,
    `Severity: ${f.severity}`,
    `Steps: ${f.steps.join(' | ')}`,
    `Expected: ${f.expected}`,
    `Actual: ${f.actual}`,
  ].join('\n');
}

type Verdict = 'confirmed' | 'not-a-bug' | 'unsure';

export function parseVerdict(text: string): Verdict | null {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return null;
  try {
    const v = (JSON.parse(m[0]) as Record<string, unknown>)['verdict'];
    return v === 'confirmed' || v === 'not-a-bug' || v === 'unsure' ? v : null;
  } catch {
    return null;
  }
}

/** Verifies reported (non-deterministic) bugs; a confident not-a-bug is demoted to needs-review. */
export async function aiVerify(gateway: ModelGateway, groups: GroupedFinding[], opts: { max?: number } = {}): Promise<VerifyResult> {
  const targets = groups.filter((g) => g.finding.type === 'bug' && !g.finding.deterministic).slice(0, opts.max ?? 20);
  let verified = 0;
  let demoted = 0;
  for (const g of targets) {
    let text: string;
    try {
      const res = await gateway.run({ tier: 'strong', system: SYSTEM, prompt: promptFor(g), estimatedCost: ESTIMATE });
      text = res.text;
    } catch (e) {
      if (e instanceof Error && STOP.has(e.name)) break;
      continue;
    }
    verified++;
    if (parseVerdict(text) === 'not-a-bug') {
      g.finding.type = 'needs-review';
      demoted++;
    }
  }
  return { verified, demoted };
}

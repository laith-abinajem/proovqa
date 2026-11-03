// AI triage (02 § pipeline step 8, "small model second"): a cheap model moves clearly
// not-user-facing needs-review findings to observation; never creates, deletes or promotes to bug.

import type { GroupedFinding } from './findings.js';

/** The gateway seam the pipeline depends on; the composition root supplies the real @proov/ai-gateway. */
export interface ModelGateway {
  run(req: {
    tier: 'small' | 'strong';
    system: string;
    prompt: string;
    estimatedCost: { inputTokens: number; outputTokens: number; usd: number };
  }): Promise<{ text: string }>;
}

export interface TriageResult {
  reviewed: number;
  movedToObservation: number;
}

const SYSTEM =
  'You triage automated website test findings. Decide if a finding is a real user-facing bug worth a person\'s time, cosmetic/internal and not user-facing, or unclear. Reply with ONE line of JSON and nothing else: {"verdict":"bug"|"not-user-facing"|"unsure","reason":"<=20 words"}.';

// A conservative over-estimate so the gateway's budget guard reserves enough before each call.
const ESTIMATE = { inputTokens: 600, outputTokens: 60, usd: 0.0001 };

// The gateway throws these by name when no more calls should be made this scan.
const STOP = new Set(['AiOffError', 'BudgetGuardError', 'AllowanceExceededError']);

function promptFor(g: GroupedFinding): string {
  const f = g.finding;
  return [
    `Title: ${f.title}`,
    `Area: ${f.category}`,
    `Automated severity: ${f.severity}`,
    `Steps: ${f.steps.join(' | ')}`,
    `Expected: ${f.expected}`,
    `Actual: ${f.actual}`,
  ].join('\n');
}

type Verdict = 'bug' | 'not-user-facing' | 'unsure';

export function parseVerdict(text: string): Verdict | null {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return null;
  try {
    const v = (JSON.parse(m[0]) as Record<string, unknown>)['verdict'];
    return v === 'bug' || v === 'not-user-facing' || v === 'unsure' ? v : null;
  } catch {
    return null;
  }
}

/** Reviews the scan's needs-review findings with the model; a clear non-user-facing one becomes an observation. */
export async function aiTriage(gateway: ModelGateway, groups: GroupedFinding[], opts: { max?: number } = {}): Promise<TriageResult> {
  const targets = groups.filter((g) => g.finding.type === 'needs-review').slice(0, opts.max ?? 25);
  let reviewed = 0;
  let movedToObservation = 0;
  for (const g of targets) {
    let text: string;
    try {
      const res = await gateway.run({ tier: 'small', system: SYSTEM, prompt: promptFor(g), estimatedCost: ESTIMATE });
      text = res.text;
    } catch (e) {
      // AI off, budget reached or allowance used up: stop. A refusal or network error on one finding: skip it.
      if (e instanceof Error && STOP.has(e.name)) break;
      continue;
    }
    reviewed++;
    if (parseVerdict(text) === 'not-user-facing') {
      g.finding.type = 'observation';
      movedToObservation++;
    }
  }
  return { reviewed, movedToObservation };
}

// Runs planned checks in a real browser: each is worked out step by step on a live page, then the
// steps that worked are replayed fresh for the verdict. Change tests and journeys share it.

import { describeStep, openStepSession, replayFlow, type FlowStep, type Pressed, type ReplayResult } from '@proov/replay';
import { exploreCheck, judgeCheck, judgeFailure, outcomeOf, type ChangeCheck, type ChangeCheckResult } from './change.js';
import type { ModelGateway } from './triage.js';

type Context = Parameters<typeof openStepSession>[0];

/** One check's result, with what the failing replay saw when it did not work. */
export interface CheckRun {
  result: ChangeCheckResult;
  failure?: { message: string; shot?: Uint8Array };
}

export async function runChecks(o: {
  gateway: ModelGateway;
  checks: ChangeCheck[];
  /** A fresh browser context, logged in as `role` when given; null when that login did not work. */
  newContext: (role?: string) => Promise<Context | null>;
  allowWrites: boolean;
  origin: string;
  /** Controls never pressed, judged on the element itself (the session and the replay apply it). */
  refuse?: (pressed: Pressed) => string | null;
  /** What the change says it does, for the review of a failure. */
  about?: string;
  /** Stores the screenshot of check `i`; its key, or null when it could not be saved. */
  saveShot: (i: number, shot: Uint8Array) => Promise<string | null>;
  onCheck?: (i: number, check: ChangeCheck) => Promise<void>;
}): Promise<CheckRun[]> {
  const runs: CheckRun[] = [];
  const rules = { allowWrites: o.allowWrites, ...(o.refuse ? { refuse: o.refuse } : {}) };
  for (const [i, check] of o.checks.entries()) {
    await o.onCheck?.(i, check);
    const look = await o.newContext(check.role);
    if (!look) {
      runs.push({ result: { ...check, outcome: 'not-verified', steps: [], reason: `the "${check.role}" test login did not work in this scan` } });
      continue;
    }
    let planned: { steps: FlowStep[] } | { reason: string };
    try {
      const live = await openStepSession(look, check.startUrl, rules);
      planned = 'problem' in live ? { reason: live.problem } : await exploreCheck(o.gateway, check, live, o.origin).finally(() => live.close());
    } finally {
      await look.close().catch(() => {});
    }
    if (!('steps' in planned)) {
      runs.push({ result: { ...check, outcome: 'not-verified', steps: [], reason: planned.reason } });
      continue;
    }
    const flow = { name: check.name, startUrl: check.startUrl, steps: planned.steps, ...(check.role ? { role: check.role } : {}) };
    const replay = async (): Promise<ReplayResult> => {
      const ctx = await o.newContext(check.role);
      if (!ctx) return { outcome: 'stopped', message: `the "${check.role}" test login did not work for the replay`, steps: [], blockedWrites: 0, finalUrl: check.startUrl };
      try {
        return await replayFlow(ctx, flow, rules);
      } finally {
        await ctx.close().catch(() => {});
      }
    };
    let r = await replay();
    let outcome = outcomeOf(flow.steps, r);
    let reason = outcome === 'passed' ? undefined : r.message;
    // A failure is run once more before it is reported; a pass on the second try is a pass.
    if (outcome === 'failed') {
      const again = await replay();
      const second = outcomeOf(flow.steps, again);
      if (second === 'passed') [outcome, reason] = ['passed', 'It failed once and worked on a second try.'];
      else if (second !== 'failed' || again.at !== r.at) [outcome, reason] = ['not-verified', `It failed once, then ${again.message ?? 'stopped elsewhere'} — not the same failure twice.`];
      r = again;
    }
    const steps = flow.steps.map((s, k) => `${k + 1}. ${describeStep(s)}`);
    // A pass is looked at once more by a call that did not write it: steps that reached the
    // result another way prove nothing about the promise.
    if (outcome === 'passed') {
      const judged = await judgeCheck(o.gateway, check, steps, r.finalUrl);
      if (judged && !judged.tests) [outcome, reason] = ['not-verified', `It ran to the end, but its steps do not test what was promised: ${judged.why}`];
    }
    // A failure gets the same second look: wrong words in the test are not a bug in the site.
    if (outcome === 'failed' && r.outline) {
      const judged = await judgeFailure(o.gateway, check, steps, steps[r.at ?? 0] ?? '', r.outline, o.about);
      if (judged && !judged.real) [outcome, reason] = ['not-verified', `It stopped at a check, but the page may be right: ${judged.why}`];
    }
    const shotKey = r.shot ? await o.saveShot(i, r.shot) : null;
    runs.push({
      result: { ...check, outcome, steps, ...(reason ? { reason } : {}), ...(shotKey ? { shotKey } : {}) },
      ...(outcome === 'failed' ? { failure: { message: r.message ?? 'The expected result did not appear.', ...(r.shot ? { shot: r.shot } : {}) } } : {}),
    });
  }
  return runs;
}

// Replay a recorded flow in a fresh browser context — no AI, the same steps every time. Each
// element is found through its locator chain (locate.ts). The safety rules of a scan apply:
// without permission every write the page makes is stopped (a flow that then cannot go on is
// "stopped", not failed — sending was off), and a step that deletes, cancels or logs out is
// never pressed in a replay.

import { safeRoute } from '@proov/browser';
import { endsSession, isDestructive, isOnSite } from '@proov/safety';
import type { BrowserContext, Page, Route } from 'playwright';
import { describeStep, type Flow, type FlowStep } from './flow.js';
import { locate } from './locate.js';

export interface ReplayOptions {
  /** Let the flow write to the site (the owner allowed sending test data, or a test site). */
  allowWrites: boolean;
  stepTimeoutMs?: number;
}

export interface StepResult {
  index: number;
  step: string;
  ok: boolean;
  ms: number;
  note?: string;
}

export interface ReplayResult {
  outcome: 'passed' | 'failed' | 'stopped';
  /** Index of the step that failed or stopped the flow. */
  at?: number;
  message?: string;
  steps: StepResult[];
  /** The page when the flow ended (JPEG). */
  shot?: Uint8Array;
  blockedWrites: number;
  finalUrl: string;
}

const isWrite = (method: string) => !['GET', 'HEAD', 'OPTIONS'].includes(method);

async function settle(page: Page) {
  await page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
}

/** Do an action and wait for a navigation it starts (listened for before the action). */
async function act(page: Page, action: () => Promise<unknown>) {
  const moved = page.waitForEvent('framenavigated', { predicate: (f) => f === page.mainFrame(), timeout: 1200 }).catch(() => null);
  await action();
  await moved;
  await settle(page);
}

/** Why a step is never replayed (it deletes, cancels or logs out), or null. */
export function neverReplayed(step: FlowStep): string | null {
  if (step.kind !== 'click') return null;
  const label = step.target.name ?? step.target.text ?? '';
  return label && (isDestructive(label) || endsSession(label)) ? `"${label}" deletes, cancels or logs out — never pressed in a replay.` : null;
}

async function runStep(page: Page, step: FlowStep, timeout: number): Promise<string | null> {
  switch (step.kind) {
    case 'goto':
      await page.goto(step.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await settle(page);
      return null;
    case 'click':
    case 'fill':
    case 'select': {
      const el = await locate(page, step.target, timeout);
      if (!el) return `Could not find ${describeStep(step).replace(/^(Click|Type "[^"]*" into|Choose "[^"]*" in) /, '')} on the page.`;
      if (step.kind === 'click') await act(page, () => el.click({ timeout }));
      else if (step.kind === 'fill') await el.fill(step.value, { timeout });
      else await act(page, () => el.selectOption(step.value, { timeout }));
      return null;
    }
    case 'press':
      await act(page, () => page.keyboard.press(step.key));
      return null;
    case 'expect-text': {
      const shown = await page
        .getByText(step.text, { exact: false })
        .first()
        .waitFor({ state: 'visible', timeout })
        .then(
          () => true,
          () => false,
        );
      return shown ? null : `"${step.text}" is not shown on the page.`;
    }
    case 'expect-url': {
      const deadline = Date.now() + timeout;
      while (!page.url().includes(step.contains)) {
        if (Date.now() > deadline) return `The address is ${page.url()}, which does not contain "${step.contains}".`;
        await page.waitForTimeout(250);
      }
      return null;
    }
  }
}

/** A new page under the replay's rules: dialogs dismissed and, without permission, every write
 *  stopped. `blocked()` counts the site's own stopped writes (an analytics beacon does not count). */
async function guardedPage(ctx: BrowserContext, startUrl: string, allowWrites: boolean): Promise<{ page: Page; blocked: () => number }> {
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.dismiss().catch(() => {}));
  let blockedWrites = 0;
  if (!allowWrites) {
    await page.route('**/*', safeRoute((route: Route) => {
      const r = route.request();
      if (!isWrite(r.method())) return route.fallback();
      if (isOnSite(r.url(), startUrl) && r.resourceType() !== 'ping') blockedWrites++;
      return route.abort('blockedbyclient');
    }));
  }
  return { page, blocked: () => blockedWrites };
}

/** One step's result in a step session: done, or why not; `stopped` when sending was off. */
export type SessionStep = { ok: true } | { ok: false; problem: string; stopped: boolean };

/** A page whose steps run one at a time, under the same rules as a replay — for a tester that
 *  chooses each next step from what the page shows. */
export interface StepSession {
  run(step: FlowStep): Promise<SessionStep>;
  /** The page's accessibility outline: its elements by role and name. */
  outline(): Promise<string>;
  url(): string;
  close(): Promise<void>;
}

/** Opens `startUrl` for a step session, or says why it did not open. */
export async function openStepSession(ctx: BrowserContext, startUrl: string, o: ReplayOptions): Promise<StepSession | { problem: string }> {
  const timeout = o.stepTimeoutMs ?? 8000;
  const { page, blocked } = await guardedPage(ctx, startUrl, o.allowWrites);
  try {
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(page);
  } catch (e) {
    await page.close().catch(() => {});
    return { problem: `The start page did not open: ${(e as Error).message.split('\n')[0]}` };
  }
  return {
    async run(step) {
      const never = neverReplayed(step);
      if (never) return { ok: false, problem: never, stopped: true };
      let problem: string | null;
      try {
        problem = await runStep(page, step, timeout);
      } catch (e) {
        problem = (e as Error).message.split('\n')[0] ?? 'the step could not run';
      }
      if (!problem) return { ok: true };
      // As in a replay: once a write was stopped, a later failure is explained by sending being off.
      return { ok: false, problem, stopped: blocked() > 0 };
    },
    outline: () => page.locator('body').ariaSnapshot({ timeout: 10_000 }),
    url: () => page.url(),
    close: () => page.close().catch(() => {}),
  };
}

export async function replayFlow(ctx: BrowserContext, flow: Flow, o: ReplayOptions): Promise<ReplayResult> {
  const timeout = o.stepTimeoutMs ?? 8000;
  const { page, blocked } = await guardedPage(ctx, flow.startUrl, o.allowWrites);
  const result: ReplayResult = { outcome: 'passed', steps: [], blockedWrites: 0, finalUrl: flow.startUrl };
  const end = async (outcome: ReplayResult['outcome'], at?: number, message?: string) => {
    result.outcome = outcome;
    if (at !== undefined) result.at = at;
    if (message) result.message = message;
    result.blockedWrites = blocked();
    result.finalUrl = page.url();
    const shot = await page.screenshot({ type: 'jpeg', quality: 65 }).catch(() => null);
    if (shot) result.shot = shot;
    return result;
  };
  try {
    await page.goto(flow.startUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await settle(page);
  } catch (e) {
    return end('failed', -1, `The start page did not open: ${(e as Error).message.split('\n')[0]}`);
  }
  for (const [index, step] of flow.steps.entries()) {
    const never = neverReplayed(step);
    if (never) {
      result.steps.push({ index, step: describeStep(step), ok: false, ms: 0, note: never });
      return end('stopped', index, never);
    }
    const t0 = Date.now();
    let problem: string | null;
    try {
      problem = await runStep(page, step, timeout);
    } catch (e) {
      problem = (e as Error).message.split('\n')[0] ?? 'the step could not run';
    }
    result.steps.push({ index, step: describeStep(step), ok: !problem, ms: Date.now() - t0, ...(problem ? { note: problem } : {}) });
    if (problem) {
      // After a stopped write the page could not go on: sending was off, not a site failure.
      if (blocked()) return end('stopped', index, `${problem} The flow needed to save something, and sending was off.`);
      return end('failed', index, problem);
    }
  }
  return end('passed');
}

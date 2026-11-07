// Replay a recorded flow in a fresh browser context — no AI, the same steps every time. Each
// element is found through its locator chain (locate.ts). The safety rules of a scan apply:
// without permission every write the page makes is stopped (a flow that then cannot go on is
// "stopped", not failed — sending was off), and a step that deletes, cancels or logs out is
// never pressed in a replay.

import { inPage, phoneTail, safeRoute } from '@proov/browser';
import { endsSession, isDestructive, isOnSite } from '@proov/safety';
import type { BrowserContext, ElementHandle, Page, Route } from 'playwright';
import { describeStep, type Flow, type FlowStep } from './flow.js';
import { locate } from './locate.js';

export interface ReplayOptions {
  /** Let the flow write to the site (the owner allowed sending test data, or a test site). */
  allowWrites: boolean;
  stepTimeoutMs?: number;
  /** Controls the caller never lets be pressed (a journey never pays or makes an account), judged
   *  on the element itself; deleting, cancelling and logging out are never pressed in any case. */
  refuse?: (pressed: Pressed) => string | null;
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
  /** The page's title and accessibility outline when a step failed, for a person or a model to read. */
  outline?: string;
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

/** What a step would press or send, read from the page itself — never from how the step named it. */
export interface Pressed {
  role: string;
  /** The name a person reads on it. */
  name: string;
  /** What else describes it: its label, its tooltip, what is inside it, a button's own address. */
  more?: string;
  /** Not what this step itself presses (typing presses nothing; Enter presses the form's default
   *  button): the deleting, cancelling and logging-out rule leaves it alone; a caller's rule sees it. */
  also?: true;
}

/** Why a step is never replayed (it deletes, cancels or logs out), or null. */
export function neverReplayed(step: FlowStep): string | null {
  if (step.kind !== 'click') return null;
  const label = step.target.name ?? step.target.text ?? '';
  return label && (isDestructive(label) || endsSession(label)) ? `"${label}" deletes, cancels or logs out — never pressed in a replay.` : null;
}

/** Why this element is never pressed: it deletes, cancels or logs out, or the caller refuses it. */
function neverPressed(p: Pressed, refuse?: (p: Pressed) => string | null): string | null {
  if (!p.also && p.name && (isDestructive(p.name) || endsSession(p.name))) return `"${p.name.slice(0, 80)}" deletes, cancels or logs out — never pressed.`;
  return refuse?.(p) ?? null;
}

/** In the page: what a step on `node` would set off. A click: the control pressed, and the form it
 *  submits by its name and address (`also`). Enter: the control itself when it is one, and its form's
 *  default button. Typing or a choice presses nothing. Those three also list the rest (`also`): the
 *  form's other buttons, and the form itself. A label stands for its control; only an <a href> is a
 *  link. Runs in the browser. */
const inspect = inPage((node: Element, step: 'click' | 'enter' | 'edit'): Pressed[] => {
  const CONTROL = 'a[href], a[onclick], button, input[type=submit], input[type=button], input[type=image], input[type=reset], [role=button], [role=link], [role=menuitem], [role=tab], [role=option]';
  const SUBMITS = 'button:not([type=button]):not([type=reset]), input[type=submit], input[type=image]';
  const home = node.getRootNode() as Document | ShadowRoot;
  const byId = (id: string) => home.getElementById?.(id) ?? document.getElementById(id);
  const words = (parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  const resolve = (at: Element): HTMLElement => {
    const direct = at.closest(CONTROL);
    if (direct) return direct as HTMLElement;
    const control = at.closest('label')?.control;
    return (control?.closest(CONTROL) ?? control ?? at) as HTMLElement;
  };
  const describe = (e: HTMLElement): Pressed => {
    const tag = e.tagName.toLowerCase();
    const own = e.getAttribute('role');
    const role = tag === 'a' && e.hasAttribute('href') && (!own || own === 'link') ? 'link' : tag === 'button' || tag === 'input' || tag === 'a' || own === 'link' ? 'button' : (own ?? tag);
    const labelled = (e.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => (id ? (byId(id)?.textContent ?? '') : '')).join(' ');
    const pictures = Array.from(e.querySelectorAll('img[alt]')).map((i) => i.getAttribute('alt')).join(' ');
    const name = words([e.getAttribute('aria-label'), labelled]) || words([e.innerText, tag === 'input' ? (e as HTMLInputElement).value : '', e.getAttribute('alt'), pictures]);
    const inside = Array.from(e.querySelectorAll('[aria-label]')).map((i) => i.getAttribute('aria-label')).join(' ');
    const labels = Array.from((e as HTMLInputElement).labels ?? []).map((l) => l.innerText).join(' ');
    const more = words([labels, e.getAttribute('title'), inside, e.getAttribute('formaction')]);
    return { role, name, ...(more ? { more } : {}) };
  };
  const formOf = (e: Element): HTMLFormElement | null => (e as HTMLInputElement).form ?? e.closest('form');
  const itself = (form: HTMLFormElement): Pressed[] => {
    const own = words([form.getAttribute('aria-label'), form.getAttribute('name'), form.id, form.getAttribute('action')]);
    return own ? [{ role: 'form', name: own, also: true }] : [];
  };
  const e = resolve(node);
  if (step === 'click') {
    const form = e.matches(SUBMITS) ? formOf(e) : null;
    return [describe(e), ...(form ? itself(form) : [])];
  }
  const pressed = (c: HTMLElement): Pressed => (step === 'enter' ? describe(c) : { ...describe(c), also: true });
  const out: Pressed[] = e.matches(CONTROL) ? [pressed(e)] : [];
  const form = formOf(e);
  if (form) {
    // form.elements leaves out image inputs (the HTML standard's old exception).
    const listed = [...Array.from(form.elements), ...Array.from(form.querySelectorAll('input[type=image]'))];
    const buttons = listed.filter((c) => c.matches('button, input[type=submit], input[type=image], input[type=button]')) as HTMLElement[];
    const first = buttons.find((c) => c.matches(SUBMITS));
    for (const c of buttons) out.push(c === first ? pressed(c) : { ...describe(c), also: true });
    out.push(...itself(form));
  }
  return out;
});

/** The first of `pressed` Proov never presses, as the step's problem, or null. */
function refusedOf(pressed: Pressed[], refuse: ((p: Pressed) => string | null) | undefined, what = ''): StepProblem {
  for (const p of pressed) {
    const never = neverPressed(p, refuse);
    if (never) return { problem: `${what}${never}`, never: true };
  }
  return null;
}

const focusedElement = inPage((): Element | null => {
  let a: Element | null = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a && a !== document.body ? a : null;
});

/** The focused element, inside open shadow roots too; null on the page itself. */
const focused = async (page: Page): Promise<ElementHandle | null> => (await page.evaluateHandle(focusedElement)).asElement();

/** A step's problem, or null when it ran; `never` when Proov refused to press it. */
type StepProblem = { problem: string; never?: true } | null;

const bodyText = (page: Page) => page.locator('body').innerText({ timeout: 2000 }).catch(() => '');

// responseStatus: Chromium 109+ (not yet in TypeScript's DOM types); 0 where a browser lacks it.
const navigationStatus = inPage((): number => (performance.getEntriesByType('navigation')[0] as (PerformanceEntry & { responseStatus?: number }) | undefined)?.responseStatus ?? 0);
const fieldValues = inPage((): string[] => Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')).map((e) => e.value));

const CURRENCY = /SAR|USD|EUR|AED|GBP|ر\.س|ريال|\$|€|£/;
const MAX_AMOUNTS_SHOWN = 3;

/** The amounts a page shows in the currency of a missing amount: what a person wants to know next. */
export function amountsInsteadOf(expected: string, shown: string): string[] {
  const unit = CURRENCY.exec(expected)?.[0];
  if (!unit || !/\d/.test(expected)) return [];
  const u = unit.replace(/[.$]/g, '\\$&');
  const amounts = shown.match(new RegExp(`${u}\\s?\\d[\\d,.]*|\\d[\\d,.]*\\s?${u}`, 'g')) ?? [];
  return [...new Set(amounts)].slice(0, MAX_AMOUNTS_SHOWN);
}

/** Why a text may be missing: the page itself failed, or it shows another amount. */
async function whyMissing(page: Page, expected: string): Promise<string> {
  const status = await page.evaluate(navigationStatus).catch(() => 0);
  if (status >= 400) return ` The page answered ${status}.`;
  const instead = amountsInsteadOf(expected, await bodyText(page));
  return instead.length ? ` It shows ${instead.join(', ')}.` : '';
}

const PHONE_LIKE = /^[\d٠-٩۰-۹\s()+.-]+$/;
const WRITTEN_NUMBER = /[\d٠-٩۰-۹][\d٠-٩۰-۹ ()+.-]*/g;

const latinDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));

/** Is this value among what a page shows? A phone number however it is written, each number on the page
 *  read by itself, as digits from two of them are no number. */
export function showsValue(shown: string[], value: string): boolean {
  const tail = PHONE_LIKE.test(value) ? phoneTail(latinDigits(value)) : null;
  if (tail) return shown.some((s) => (s.match(WRITTEN_NUMBER) ?? []).some((n) => latinDigits(n).replace(/\D/g, '').includes(tail)));
  const plain = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  return shown.some((s) => plain(s).includes(plain(value)));
}

const documentLoaded = inPage((): number => performance.timeOrigin);

/** Each page's remembered value, and the document it was read from. Proov writes it into no step, reason or
 *  prompt; the page itself may show it, as any page's own text reaches the outline and a screenshot. */
const remembered = new WeakMap<Page, { value: string; document: number }>();

/** Why these texts are not shown in this order, or null when they are. */
export function orderProblem(texts: string[], shown: string): string | null {
  const page = shown.toLowerCase();
  let from = 0;
  let last = '';
  for (const t of texts) {
    const at = page.indexOf(t.toLowerCase(), from);
    if (at < 0) return page.includes(t.toLowerCase()) ? `"${t}" is not shown after "${last}" on the page.` : `"${t}" is not shown on the page.`;
    from = at + t.length;
    last = t;
  }
  return null;
}

/** Each page's text before its last action, for a proof that the action changed anything. */
const beforeAction = new WeakMap<Page, string>();

async function runStep(page: Page, step: FlowStep, timeout: number, refuse?: (p: Pressed) => string | null): Promise<StepProblem> {
  if (step.kind === 'click' || step.kind === 'fill' || step.kind === 'select' || step.kind === 'press') beforeAction.set(page, await bodyText(page));
  if (step.kind === 'goto') beforeAction.delete(page);
  switch (step.kind) {
    case 'goto':
      await page.goto(step.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await settle(page);
      return null;
    case 'click':
    case 'fill':
    case 'select': {
      const found = await locate(page, step.target, timeout);
      // The element itself, held: the one judged is the one pressed, even if the page changes.
      const el = found ? await found.elementHandle({ timeout }).catch(() => null) : null;
      if (!el) return { problem: `Could not find ${describeStep(step).replace(/^(Click|Type "[^"]*" into|Choose "[^"]*" in) /, '')} on the page.` };
      try {
        if (step.kind === 'click') {
          const refused = refusedOf(await el.evaluate(inspect, 'click' as const), refuse);
          if (refused) return refused;
          await act(page, () => el.click({ timeout }));
        } else {
          // Typing or a choice presses nothing, but can send its form (a code field, a select that
          // submits on change): only a caller's own rule judges the form it is in.
          const refused = refusedOf(await el.evaluate(inspect, 'edit' as const), refuse, step.kind === 'fill' ? 'Typing here could send a form: ' : 'Choosing here could send a form: ');
          if (refused) return refused;
          if (step.kind === 'fill') await el.fill(step.value, { timeout });
          else await act(page, () => el.selectOption(step.value, { timeout }));
        }
        return null;
      } finally {
        await el.dispose().catch(() => {});
      }
    }
    case 'press': {
      const at = step.key === 'Enter' ? await focused(page) : null;
      if (!at) {
        await act(page, () => page.keyboard.press(step.key));
        return null;
      }
      // Enter goes to the element judged, not to whatever holds the focus a moment later.
      try {
        const refused = refusedOf(await at.evaluate(inspect, 'enter' as const), refuse, 'Enter would press or send it: ');
        if (refused) return refused;
        await act(page, () => at.press('Enter', { timeout }));
        return null;
      } finally {
        await at.dispose().catch(() => {});
      }
    }
    case 'expect-text': {
      const shown = await page
        .getByText(step.text, { exact: false })
        .first()
        .waitFor({ state: 'visible', timeout })
        .then(
          () => true,
          () => false,
        );
      return shown ? null : { problem: `"${step.text}" is not shown on the page.${await whyMissing(page, step.text)}` };
    }
    case 'expect-url': {
      const deadline = Date.now() + timeout;
      while (!page.url().includes(step.contains)) {
        if (Date.now() > deadline) return { problem: `The address is ${page.url()}, which does not contain "${step.contains}".` };
        await page.waitForTimeout(250);
      }
      return null;
    }
    case 'expect-order': {
      const deadline = Date.now() + timeout;
      for (;;) {
        const problem = orderProblem(step.texts, await bodyText(page));
        if (!problem) return null;
        if (Date.now() > deadline) return { problem };
        await page.waitForTimeout(250);
      }
    }
    case 'expect-change': {
      const before = beforeAction.get(page);
      if (before === undefined) return { problem: 'No action on this page came before this check.' };
      const deadline = Date.now() + timeout;
      while ((await bodyText(page)) === before) {
        if (Date.now() > deadline) return { problem: 'Nothing on the page changed after the last step.' };
        await page.waitForTimeout(250);
      }
      return null;
    }
    case 'remember': {
      const found = await locate(page, step.target, timeout);
      if (!found) return { problem: `Could not find ${describeStep(step).replace(/^Remember the value of /, '')} on the page.` };
      const value = await found.inputValue({ timeout }).catch(() => found.innerText({ timeout }));
      if (!value.trim()) return { problem: 'That field is empty, so there is no value to remember.' };
      remembered.set(page, { value, document: await page.evaluate(documentLoaded) });
      return null;
    }
    case 'expect-remembered': {
      const kept = remembered.get(page);
      if (!kept) return { problem: 'No value was remembered before this check.' };
      const deadline = Date.now() + timeout;
      for (;;) {
        // A field on the page it was read from may hold it only because the save did nothing.
        const loadedSince = (await page.evaluate(documentLoaded).catch(() => kept.document)) !== kept.document;
        if (showsValue([await bodyText(page), ...(loadedSince ? await page.evaluate(fieldValues).catch(() => []) : [])], kept.value)) return null;
        if (Date.now() > deadline) return { problem: 'The value read before the action is no longer shown on the page.' };
        await page.waitForTimeout(250);
      }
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
      // A step Proov never takes is told to the tester, who can then try another way.
      const never = neverReplayed(step);
      if (never) return { ok: false, problem: never, stopped: false };
      let r: StepProblem;
      try {
        r = await runStep(page, step, timeout, o.refuse);
      } catch (e) {
        r = { problem: (e as Error).message.split('\n')[0] ?? 'the step could not run' };
      }
      if (!r) return { ok: true };
      // As in a replay: once a write was stopped, a later failure is explained by sending being off.
      return { ok: false, problem: r.problem, stopped: !r.never && blocked() > 0 };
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
    if (outcome === 'failed') {
      const outline = await page.locator('body').ariaSnapshot({ timeout: 5_000 }).catch(() => null);
      const title = await page.title().catch(() => '');
      if (outline) result.outline = title ? `Page title: ${title}\n${outline}` : outline;
    }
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
    let r: StepProblem;
    try {
      r = await runStep(page, step, timeout, o.refuse);
    } catch (e) {
      r = { problem: (e as Error).message.split('\n')[0] ?? 'the step could not run' };
    }
    result.steps.push({ index, step: describeStep(step), ok: !r, ms: Date.now() - t0, ...(r ? { note: r.problem } : {}) });
    if (r) {
      // A control Proov never presses stops the replay; it is not the site's failure.
      if (r.never) return end('stopped', index, r.problem);
      // After a stopped write the page could not go on: sending was off, not a site failure.
      if (blocked()) return end('stopped', index, `${r.problem} The flow needed to save something, and sending was off.`);
      return end('failed', index, r.problem);
    }
  }
  return end('passed');
}

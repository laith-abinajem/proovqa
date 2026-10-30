// Recording a flow: a browser Proov drives on the owner's behalf, shown in the dashboard as a
// picture of the page. The owner clicks on the picture, types and presses keys; each action is
// done in the real page and written down as a step with a locator chain for the element. Clicks
// into a text field are not steps (the typing is). Passwords are never recorded (start the flow
// logged in as a saved test account instead), and the browser stays on the site.

import { inPage, safeRoute, type BrowserSession, type ContextOptions } from '@proov/browser';
import { isOnSite } from '@proov/safety';
import type { Page } from 'playwright';
import { describeStep, type FlowStep, type Target } from './flow.js';
import { describeElement } from './locate.js';

type BrowserContext = Awaited<ReturnType<BrowserSession['newContext']>>;

export interface RecorderAnswer {
  /** The step written down, if the action made one. */
  step?: FlowStep;
  /** Something the owner should know ("passwords are not recorded" …). */
  message?: string;
  /** Options of a dropdown that was clicked (choose one with choose()). */
  options?: { value: string; label: string }[];
}

// Read inside the page: the focused field's value; whether an element is a <select>, its options.
const focusedValue = inPage(() => {
  const el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
  return el && 'value' in el ? String(el.value) : '';
});
const isSelect = inPage((el: Element) => el.tagName === 'SELECT');
const optionsOf = inPage((el: Element) => Array.from((el as HTMLSelectElement).options).map((o) => ({ value: o.value, label: o.text.trim() })));

const currentValue = async (page: Page) => page.evaluate(focusedValue).catch(() => '');

export class Recorder {
  readonly steps: FlowStep[] = [];
  private lastSelect: Target | null = null;

  private constructor(
    private readonly ctx: BrowserContext,
    private readonly page: Page,
    readonly startUrl: string,
  ) {}

  /** Open the start page in a fresh context (logged in through `opts.storageState` if given). */
  static async start(session: BrowserSession, startUrl: string, opts: ContextOptions = {}): Promise<Recorder> {
    const ctx = await session.newContext(opts);
    try {
      const page = await ctx.newPage();
      page.on('dialog', (d) => void d.dismiss().catch(() => {}));
      // The recording stays on the site: leaving it is stopped.
      await page.route('**/*', safeRoute((route) => {
        const r = route.request();
        if (r.isNavigationRequest() && r.frame() === page.mainFrame() && !isOnSite(r.url(), startUrl)) return route.abort('blockedbyclient');
        return route.fallback();
      }));
      await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      return new Recorder(ctx, page, startUrl);
    } catch (e) {
      // A start that failed (site down, too slow) leaves nothing open on the shared browser.
      await ctx.close().catch((closing: unknown) => console.warn(`[recorder] closing a failed start: ${(closing as Error).message}`));
      throw e;
    }
  }

  /** The page as the owner sees it: a JPEG of the viewport, its address and size. */
  async screen(): Promise<{ jpeg: Uint8Array; url: string; width: number; height: number }> {
    const size = this.page.viewportSize() ?? { width: 1280, height: 800 };
    return { jpeg: await this.page.screenshot({ type: 'jpeg', quality: 70 }), url: this.page.url(), ...size };
  }

  /** Do an action and let the page settle — including a navigation it starts (listened for
   *  before the action: a plain "wait for load" would return for the old page). */
  private async act(action: () => Promise<unknown>) {
    const moved = this.page.waitForEvent('framenavigated', { predicate: (f) => f === this.page.mainFrame(), timeout: 1200 }).catch(() => null);
    await action();
    await moved;
    await this.page.waitForLoadState('load', { timeout: 10_000 }).catch(() => {});
    await this.page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
  }

  /** A click at a point of the viewport. */
  async click(x: number, y: number): Promise<RecorderAnswer> {
    const t = await this.page.evaluate(describeElement, { x, y }).catch(() => null);
    if (!t) return { message: 'Nothing to click there.' };
    const { editable, password, ...target } = t as Target & { editable: boolean; password: boolean };
    if (target.role === 'combobox' && (await this.page.locator(target.css).evaluate(isSelect).catch(() => false))) {
      this.lastSelect = target;
      const options = await this.page.locator(target.css).evaluate(optionsOf).catch(() => []);
      return { options, message: 'Choose an option.' };
    }
    await this.act(() => this.page.mouse.click(x, y));
    if (editable || password) return {};
    const step: FlowStep = { kind: 'click', target };
    this.steps.push(step);
    return { step };
  }

  /** Text typed into the focused field (merged into one step per field). */
  async type(text: string): Promise<RecorderAnswer> {
    const t = await this.page.evaluate(describeElement, null).catch(() => null);
    if (!t || !(t as { editable: boolean }).editable) return { message: 'Click into a field first.' };
    if ((t as { password: boolean }).password) return { message: 'Passwords are not recorded. Start the flow logged in as a saved test account instead.' };
    const { editable: _e, password: _p, ...target } = t as Target & { editable: boolean; password: boolean };
    await this.page.keyboard.type(text);
    const value = await currentValue(this.page);
    const last = this.steps.at(-1);
    if (last?.kind === 'fill' && last.target.css === target.css) {
      last.value = value;
      return { step: last };
    }
    const step: FlowStep = { kind: 'fill', target, value };
    this.steps.push(step);
    return { step };
  }

  async press(key: 'Enter' | 'Tab' | 'Escape'): Promise<RecorderAnswer> {
    await this.act(() => this.page.keyboard.press(key));
    const step: FlowStep = { kind: 'press', key };
    this.steps.push(step);
    return { step };
  }

  /** An option of the dropdown clicked last. */
  async choose(value: string): Promise<RecorderAnswer> {
    if (!this.lastSelect) return { message: 'Click a dropdown first.' };
    const select = this.lastSelect;
    await this.act(() => this.page.locator(select.css).selectOption(value));
    const step: FlowStep = { kind: 'select', target: this.lastSelect, value };
    this.steps.push(step);
    return { step };
  }

  /** Open an address on the site. */
  async goto(url: string): Promise<RecorderAnswer> {
    const to = new URL(url, this.page.url()).href;
    if (!isOnSite(to, this.startUrl)) return { message: 'A flow stays on the site.' };
    await this.act(() => this.page.goto(to, { waitUntil: 'domcontentloaded', timeout: 30_000 }));
    const step: FlowStep = { kind: 'goto', url: to };
    this.steps.push(step);
    return { step };
  }

  /** A check: this text must be shown at this point of the flow (it is shown now). */
  async expectText(text: string): Promise<RecorderAnswer> {
    const shown = await this.page.getByText(text, { exact: false }).first().isVisible().catch(() => false);
    if (!shown) return { message: `"${text}" is not shown on the page now — a check must hold when you add it.` };
    const step: FlowStep = { kind: 'expect-text', text };
    this.steps.push(step);
    return { step };
  }

  /** Remove a step (the last one by default). */
  undo(index = this.steps.length - 1): void {
    if (index >= 0 && index < this.steps.length) this.steps.splice(index, 1);
  }

  get summary(): string[] {
    return this.steps.map(describeStep);
  }

  async close(): Promise<void> {
    await this.ctx.close().catch(() => {});
  }
}

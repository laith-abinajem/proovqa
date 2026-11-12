// Element-by-element exercise (page pass step 4) — safe, AI-free.
// Clicks visible non-link controls one by one and checks that each does *something*
// (DOM change, navigation, network request, focus/dialog). A control that does nothing on two
// tries is a "dead click" (Purpose oracle). A click after which the page shows a new error
// message ("Something went wrong", a red toast) or the site's server fails (HTTP 5xx) is an
// error after a click — the most common app bug in the public trackers Proov learned from
// (docs/research/public-issues). Safety: the action guard skips destructive and
// submit controls, and a network guard blocks every first-party write on production, so
// exercising can never place an order, send a form or delete anything; an error that follows
// a write Proov blocked is the block's doing, so it is never reported.

import type { Dialog, Page, Route } from 'playwright';
import { guardAction, type ActionContext } from '@proov/safety';
import type { DetectorCandidate } from './browser-types.js';
import { SENDS_FORM, type SendsForm } from './forms.js';
import { inPage } from './in-page.js';
import { guardNetwork, SAFE_METHODS, type NetWatch } from './net-guard.js';
import { addRoute } from './safe-route.js';

export interface ExerciseOptions {
  envType: 'production' | 'test';
  permittedForms?: string[];
  denylist?: string[];
  maxElements?: number;
  /** Time budget for the whole exercise; controls left when it runs out are listed as skipped. Default 60 s. */
  budgetMs?: number;
  /** Local development of your own site on localhost/private addresses. */
  allowPrivate?: boolean;
}

/** Messages that say an action failed, in English and Arabic. Kept to failure wording: "error"
 *  alone also names form-field hints and error-page links. */
export const ERROR_WORDING =
  /something went wrong|an? (unexpected |unknown |internal )?error (has )?(occurred|happened)|unexpected error|internal server error|server error|request failed|network error|failed to (load|save|fetch|update|delete|create|send|process|complete)|could ?n[o'’]t (be )?(load|save|complete|process|update|create|fetch)|unable to (load|save|complete|process|update|create|fetch)|access denied|permission denied|حدث خطأ|خطأ غير متوقع|خطأ في الخادم|فشل (في )?(التحميل|الحفظ|الإرسال|التحديث|الحذف|الإنشاء)|تعذّ?ر (التحميل|الحفظ|الإرسال|التحديث|إكمال)|ليس لديك صلاحية/i;
export interface ExerciseResult {
  total: number;
  tested: number;
  /** Controls clicked and then watched for an error message (toggles are only checked for doing anything). */
  clicked: number;
  skipped: { label: string; reason: string }[];
  candidates: DetectorCandidate[];
}

interface Tagged {
  idx: number;
  label: string;
  /** False when the control has no text, aria-label or title — we can't tell what it is for. */
  labelled: boolean;
  selector: string;
}

const tagInPage = inPage((): Tagged[] => {
  const out: Tagged[] = [];
  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>('button, [role="button"], [aria-haspopup], summary, a:not([href]), [onclick]'),
  );
  let i = 0;
  for (const el of nodes) {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (r.width < 4 || r.height < 4 || !el.checkVisibility() || style.visibility === 'hidden' || style.display === 'none') continue;
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') continue;
    // An <a> with no address is a control only when it looks like one (a pointer, a role, a tab stop, onclick); a named anchor is a link's target.
    if (el.tagName === 'A' && !el.matches('[role], [tabindex], [onclick], [aria-haspopup]') && style.cursor !== 'pointer') continue;
    const inForm = !!el.closest('form');
    const type = (el.getAttribute('type') ?? (el.tagName === 'BUTTON' ? 'submit' : '')).toLowerCase();
    if (inForm && type === 'submit') continue; // submits are never exercised
    // Its visible text: an inline SVG's style sheet is text, but no one sees it.
    const label = (el.getAttribute('aria-label') || ('innerText' in el ? el.innerText : '') || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    el.setAttribute('data-proov-idx', String(i));
    out.push({ idx: i, label: label || `(${el.tagName.toLowerCase()} without label)`, labelled: !!label, selector: `[data-proov-idx="${i}"]` });
    i++;
  }
  return out;
});

/** A filter or a toggle: a named checkbox, radio button or list outside any form a person sends, that acts as it is used. */
interface Toggle {
  position: number;
  label: string;
  selector: string;
  /** A list: the option using it would choose. */
  next?: string;
}

const TOGGLES = 'input[type="checkbox"], input[type="radio"], select';
const MAX_TOGGLES = 8;

const tagToggles = inPage(([all, sends]: [string, SendsForm]): Toggle[] => {
  const out: Toggle[] = [];
  const SAVE = new RegExp(sends.saveWords, 'i');
  const sendable = (f: HTMLFormElement | null) =>
    !!f && (!!f.querySelector(sends.buttons) || f.querySelectorAll(sends.enter).length === 1 || Array.from(f.querySelectorAll<HTMLElement>('[role="button"], input[type="button"], button[type="button"]')).some((b) => b.getBoundingClientRect().width > 0 && SAVE.test((b.textContent || (b as HTMLInputElement).value || b.getAttribute('aria-label') || '').trim())));
  Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(all)).forEach((el, position) => {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    // A box in a table's row picks that row for something else: it is no filter.
    if (sendable(el.closest('form')) || el.closest('tr, [role="row"]') || el.disabled || r.width < 4 || r.height < 4 || !el.checkVisibility() || style.visibility === 'hidden' || style.display === 'none') return;
    const list = el.tagName === 'SELECT';
    if (list ? (el as HTMLSelectElement).options.length < 2 : (el as HTMLInputElement).type === 'radio' && (el as HTMLInputElement).checked) return;
    // A list inside its label would add its options to the name.
    const named = el.labels?.[0]?.cloneNode(true) as HTMLElement | undefined;
    named?.querySelectorAll('select').forEach((inner) => inner.remove());
    const label = (el.getAttribute('aria-label') || named?.textContent || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!label) return;
    el.setAttribute('data-proov-toggle', String(position));
    const select = el as HTMLSelectElement;
    out.push({ position, label, selector: `[data-proov-toggle="${position}"]`, ...(list ? { next: select.options[(select.selectedIndex + 1) % select.options.length]?.text.trim() ?? '' } : {}) });
  });
  return out;
});

/** The page as a number: its text, markup and the other controls' states, without the used control's own
 *  state, so a page that only draws itself again the same comes out the same. */
const pageState = inPage(([all, position]: [string, number]): number => {
  const others = Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(all))
    .map((el, i) => (i === position ? '' : `${(el as HTMLInputElement).checked ?? ''}${el.value}`))
    .join(',');
  const markup = document.documentElement.outerHTML.replace(/\s(checked|selected)(="[^"]*")?/g, '').replace(/\sdata-proov-[\w-]+="[^"]*"/g, '');
  const text = `${document.body.innerText}|${others}|${markup}`;
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return hash;
});

/** The next option of a list, round to the first after the last. */
const nextOption = inPage((el: Element): number => ((el as HTMLSelectElement).selectedIndex + 1) % (el as HTMLSelectElement).options.length);

type Watched = { __proovMut: number; __proovObs?: MutationObserver; __proovValues?: [Element, string][]; __proovValue?: (el: Element) => string };
// What a person sees change: the markup, or a value a script sets without touching it (a quantity box's number, a ticked box).
const watchChanges = inPage(() => {
  const w = window as unknown as Watched;
  w.__proovMut = 0;
  w.__proovObs?.disconnect();
  w.__proovObs = new MutationObserver((m) => {
    w.__proovMut += m.length;
  });
  w.__proovObs.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  w.__proovValue = (el) => {
    const c = el as HTMLInputElement & HTMLSelectElement;
    return `${c.value}|${c.checked}|${c.selectedIndex}`;
  };
  w.__proovValues = Array.from(document.querySelectorAll('input, textarea, select'), (el) => [el, w.__proovValue!(el)]);
});
/** Moves the number box grouped with the control (its parent's only field) one step inside its limits, when it sits at its min or max; the value set, or null. */
const stepInside = inPage((selector: string): string | null => {
  const fields = document.querySelector(selector)?.parentElement?.querySelectorAll('input, select, textarea') ?? [];
  const box = fields.length === 1 && fields[0] instanceof HTMLInputElement && fields[0].type === 'number' ? fields[0] : null;
  if (!box || box.value === '') return null;
  const atMin = box.min !== '' && Number(box.value) <= Number(box.min);
  const atMax = box.max !== '' && Number(box.value) >= Number(box.max);
  // A box with step="any" has no step to take (stepUp would throw).
  if ((!atMin && !atMax) || box.step.toLowerCase() === 'any') return null;
  const was = box.value;
  if (atMin) box.stepUp();
  else box.stepDown();
  if (box.value === was) return null;
  box.dispatchEvent(new Event('input', { bubbles: true }));
  box.dispatchEvent(new Event('change', { bubbles: true }));
  return box.value;
});
const changeCount = inPage(() => {
  const w = window as unknown as Watched;
  return w.__proovMut + (w.__proovValues ?? []).filter(([el, was]) => el.isConnected && w.__proovValue!(el) !== was).length;
});

/** Visible messages on the page that say something failed (the wording is passed in). */
const visibleErrors = inPage(({ source, flags }: { source: string; flags: string }): string[] => {
  const wording = new RegExp(source, flags);
  const out = new Set<string>();
  // Most pages say no such thing: one read of the whole text spares the box-by-box walk.
  if (!wording.test(document.body?.innerText ?? '')) return [];
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
  };
  // Alerts, toasts and live regions first; then any short block of text.
  const boxes = document.querySelectorAll<HTMLElement>('[role="alert"], [role="status"], [aria-live], [class*="toast" i], [class*="snackbar" i], [class*="notification" i], [class*="alert" i], [class*="error" i], [class*="message" i], p, div, span, li');
  for (const el of Array.from(boxes)) {
    const text = (el.innerText || '').trim().replace(/\s+/g, ' ');
    if (!text || text.length > 200 || !wording.test(text) || !shown(el)) continue;
    // The innermost box that holds the message: its parents would repeat it.
    if (Array.from(el.children).some((c) => wording.test((c as HTMLElement).innerText || ''))) continue;
    out.add(text.slice(0, 160));
  }
  return [...out];
});
// Which element has focus, by identity: buttons often share their first hundred characters of markup.
const activeElement = inPage((): string => {
  const el = document.activeElement;
  if (!el || el === document.body) return '';
  const idx = el.getAttribute('data-proov-idx');
  return idx === null ? `${el.tagName} ${Array.prototype.indexOf.call(document.getElementsByTagName('*'), el)}` : `control ${idx}`;
});

/** What the page keeps in the browser for itself (a compare list, a closed tip), as it was when it opened. */
type KeptState = { local: [string, string][]; session: [string, string][] } | null;
// A page with no storage of its own (a data: or sandboxed page) refuses the access: it has nothing to put back.
const readKept = inPage((): KeptState => {
  try {
    return { local: Object.entries(localStorage), session: Object.entries(sessionStorage) };
  } catch {
    return null;
  }
});
/** Puts the kept state back; true when the page's storage had changed, so the page must load again to read it. */
const writeKept = inPage((kept: NonNullable<KeptState>): boolean => {
  const same = (store: Storage, entries: [string, string][]) => store.length === entries.length && entries.every(([k, v]) => store.getItem(k) === v);
  if (same(localStorage, kept.local) && same(sessionStorage, kept.session)) return false;
  localStorage.clear();
  sessionStorage.clear();
  for (const [k, v] of kept.local) localStorage.setItem(k, v);
  for (const [k, v] of kept.session) sessionStorage.setItem(k, v);
  return true;
});

/** The page as it opened, with what it keeps in the browser put back: what Proov's own clicks left there (four
 *  products in a compare list of four) does not decide what the next control does. */
async function reopen(page: Page, url: string, kept: KeptState): Promise<void> {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  if (kept && (await page.evaluate(writeKept, kept))) await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForTimeout(500);
}

async function tagClickables(page: Page): Promise<Tagged[]> {
  return page.evaluate(tagInPage);
}

interface ClickOutcome {
  active: boolean;
  /** Failure messages that were not on the page before the click. */
  newErrors: string[];
  /** The site's 5xx answers to requests the click made. */
  failed: { url: string; status: number }[];
  /** The click made a write Proov blocked. */
  blocked: boolean;
}

const errorsOn = (page: Page) => page.evaluate(visibleErrors, { source: ERROR_WORDING.source, flags: ERROR_WORDING.flags }).catch(() => [] as string[]);

/** Dialogs the page opened (a prompt for a new name, an alert): every page answers them, so they leave no other trace. */
interface Asked {
  dialogs: number;
}

async function clickOnce(page: Page, selector: string, startUrl: string, net: NetWatch, asked: Asked): Promise<ClickOutcome> {
  await page.evaluate(watchChanges);
  const before = net.count;
  const dialogsBefore = asked.dialogs;
  const blockedBefore = net.blocked;
  const failedBefore = net.failed.length;
  const errorsBefore = new Set(await errorsOn(page));
  const focusBefore = await page.evaluate(activeElement);
  await page.locator(selector).first().click({ timeout: 2500 });
  await page.waitForTimeout(900);
  const failed = net.failed.slice(failedBefore);
  const blocked = net.blocked > blockedBefore;
  if (page.url() !== startUrl) {
    const after = await errorsOn(page);
    return { active: true, newErrors: after.filter((e) => !errorsBefore.has(e)), failed, blocked };
  }
  const changed = await page.evaluate(changeCount).catch(() => 1);
  const focusAfter = await page.evaluate(activeElement).catch(() => '');
  // A click that only moves focus onto the element itself does not count as doing something.
  const focusMovedElsewhere = focusAfter !== focusBefore && !focusAfter.startsWith('control ');
  const newErrors = changed > 0 ? (await errorsOn(page)).filter((e) => !errorsBefore.has(e)) : [];
  return { active: changed > 0 || net.count > before || focusMovedElsewhere || asked.dialogs > dialogsBefore, newErrors, failed, blocked };
}

/** A toggle whose use changes nothing on the page and sends nothing. Mutations do not count here: a
 *  page often draws itself again the same. Put to a person, as a toggle may act only through its look. */
async function useToggles(page: Page, url: string, kept: KeptState, net: NetWatch, actionCtx: ActionContext, stopAt: number, result: ExerciseResult): Promise<void> {
  const toggles = (await page.evaluate(tagToggles, [TOGGLES, SENDS_FORM] as [string, SendsForm])).slice(0, MAX_TOGGLES);
  result.total += toggles.length;
  // Using a toggle only asks whether anything happens, and trying to write answers that: on any site,
  // a status list set to "Cancelled" must not reach the server.
  let writes = 0;
  const unroute = await addRoute(page, (route: Route) => {
    if (SAFE_METHODS.has(route.request().method().toUpperCase())) return route.fallback();
    writes++;
    return route.abort('blockedbyclient');
  });
  try {
    for (const [k, { position, label }] of toggles.entries()) {
      if (Date.now() > stopAt) {
        for (const rest of toggles.slice(k)) result.skipped.push({ label: rest.label, reason: 'time-budget' });
        return;
      }
      await useToggle(page, url, kept, net, actionCtx, position, label, () => writes, result);
    }
  } finally {
    await unroute();
  }
}

/** One toggle, used from the page as it opened: another toggle's effect does not count for it. */
async function useToggle(page: Page, url: string, kept: KeptState, net: NetWatch, actionCtx: ActionContext, position: number, label: string, writes: () => number, result: ExerciseResult): Promise<void> {
  try {
    await reopen(page, url, kept);
    const again = (await page.evaluate(tagToggles, [TOGGLES, SENDS_FORM] as [string, SendsForm])).find((t) => t.position === position && t.label === label);
    if (!again) {
      result.skipped.push({ label, reason: 'gone-after-an-earlier-control' });
      return;
    }
    // Judged on what it would choose as the page stands now.
    const decision = guardAction({ verb: 'click', targetLabel: again.next === undefined ? label : `${label} ${again.next}` }, actionCtx);
    if (!decision.allow) {
      result.skipped.push({ label, reason: decision.reason });
      return;
    }
    const before = await page.evaluate(pageState, [TOGGLES, position] as [string, number]);
    const sent = net.count;
    const wrote = writes();
    const at = page.locator(again.selector).first();
    if (again.next !== undefined) await at.selectOption({ index: await at.evaluate(nextOption) }, { timeout: 2500 });
    else await at.click({ timeout: 2500 });
    await page.waitForTimeout(900);
    result.tested++;
    if (page.url() !== url || net.count > sent || writes() > wrote || (await page.evaluate(pageState, [TOGGLES, position] as [string, number])) !== before) return;
    result.candidates.push({
      detector: 'exercise',
      ruleId: 'ui-dead-click',
      category: 'functional',
      severity: 'S3',
      oracle: 'purpose',
      deterministic: false,
      reproductions: 1,
      needsReview: true,
      title: `Control does nothing when clicked: "${label}"`,
      locator: label,
      detail: 'Using it changed nothing on the page and sent nothing. A person should check whether it is meant to do something here.',
    });
  } catch (e) {
    result.skipped.push({ label, reason: `not-clickable: ${(e as Error).message.split('\n')[0]}` });
  }
}

/** The finding for a click the page answered with an error, or null. */
export function errorAfterClick(label: string, selector: string, o: Pick<ClickOutcome, 'newErrors' | 'failed' | 'blocked'>): DetectorCandidate | null {
  // A write Proov blocked explains any error that follows it.
  if (o.blocked) return null;
  if (!o.newErrors.length && !o.failed.length) return null;
  const server = o.failed[0];
  const said = o.newErrors.length ? `The page showed: "${o.newErrors[0]}".` : '';
  const answered = server ? `The site's server answered HTTP ${server.status} for ${server.url}.` : '';
  return {
    detector: 'exercise',
    ruleId: 'ui-error-after-click',
    category: 'functional',
    severity: server ? 'S2' : 'S3',
    oracle: 'purpose',
    deterministic: false,
    reproductions: 1,
    title: `Clicking "${label}" ends in an error`,
    locator: selector,
    detail: [said, answered].filter(Boolean).join(' '),
  };
}

export async function exerciseElements(page: Page, url: string, opts: ExerciseOptions): Promise<ExerciseResult> {
  const actionCtx: ActionContext = {
    envType: opts.envType,
    permittedForms: opts.permittedForms ?? [],
    denylist: opts.denylist ?? [],
  };
  const guard = await guardNetwork(page, url, opts);
  const net = guard.net;

  const result: ExerciseResult = { total: 0, tested: 0, clicked: 0, skipped: [], candidates: [] };
  const kept = await page.evaluate(readKept);
  const asked: Asked = { dialogs: 0 };
  const onDialog = (d: Dialog) => {
    asked.dialogs++;
    // Answered as the session's pages answer them; a page with no other listener would otherwise wait forever, and a
    // dialog another listener answered first refuses a second answer.
    void d.dismiss().catch(() => {});
  };
  page.on('dialog', onDialog);
  try {
    let tagged = await tagClickables(page);
    result.total = tagged.length;
    const max = opts.maxElements ?? 15;
    const stopAt = Date.now() + (opts.budgetMs ?? 60_000);
    for (let k = 0; k < Math.min(tagged.length, max); k++) {
      const t = tagged[k]!;
      if (Date.now() > stopAt) {
        for (const rest of tagged.slice(k, max)) result.skipped.push({ label: rest.label, reason: 'time-budget' });
        break;
      }
      const decision = guardAction({ verb: 'click', targetLabel: t.label }, actionCtx);
      if (!decision.allow) {
        result.skipped.push({ label: t.label, reason: decision.reason });
        continue;
      }
      try {
        if ((await page.locator(t.selector).count()) === 0) {
          result.skipped.push({ label: t.label, reason: 'element-gone' });
          continue;
        }
        let shot: Uint8Array | undefined;
        const first = await clickOnce(page, t.selector, page.url(), net, asked);
        result.tested++;
        result.clicked++;
        const failure = errorAfterClick(t.label, t.selector, first);
        if (failure) {
          const pageShot = await page.screenshot({ type: 'jpeg', quality: 70, timeout: 3000 }).catch(() => undefined);
          const found: DetectorCandidate = { ...failure, ...(pageShot ? { shot: pageShot } : {}) };
          result.candidates.push(found);
          // Once more on a freshly loaded page before it counts as a bug; seen once it stays "needs review".
          try {
            await reopen(page, url, kept);
            tagged = await tagClickables(page);
            const same = tagged.find((x) => x.label === t.label);
            if (same && errorAfterClick(t.label, t.selector, await clickOnce(page, same.selector, page.url(), net, asked))) found.reproductions = 2;
          } catch (e) {
            found.detail = `${found.detail} (A second try could not run: ${(e as Error).message.split('\n')[0]}.)`;
          }
        }
        if (!first.active) {
          // Once more on the page as it opened before calling it dead: the earlier clicks may have filled a list it adds to.
          shot = await page.locator(t.selector).first().screenshot({ type: 'jpeg', quality: 70, timeout: 3000 }).catch(() => undefined);
          await reopen(page, url, kept);
          tagged = await tagClickables(page);
          const same = tagged.find((x) => x.selector === t.selector && x.label === t.label);
          const tryAgain = async (selector: string) => clickOnce(page, selector, page.url(), net, asked).then((o) => o.active).catch(() => true);
          // A stepper's button beside a number box at its min or max rightly does nothing there: tried again with the box a step inside.
          const again = !same || (await tryAgain(same.selector)) || ((await page.evaluate(stepInside, same.selector)) !== null && (await tryAgain(same.selector)));
          if (!again) {
            result.candidates.push({
              detector: 'exercise',
              ruleId: 'ui-dead-click',
              category: 'functional',
              severity: 'S3',
              oracle: 'purpose',
              deterministic: false,
              reproductions: 2,
              title: `Control does nothing when clicked: "${t.label}"`,
              locator: t.selector,
              detail: t.labelled
                ? 'No DOM change, navigation, network request or focus change after 2 clicks.'
                : 'No DOM change, navigation, network request or focus change after 2 clicks. The control has no label, so its purpose is unknown — a person should check it.',
              ...(t.labelled ? {} : { needsReview: true }),
              ...(shot ? { shot } : {}),
            });
          }
        }
        // If the click navigated, go back to the page and re-tag (indexes may change).
        if (page.url() !== url) {
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {});
          await page.waitForTimeout(500);
          tagged = await tagClickables(page);
        }
      } catch (e) {
        result.skipped.push({ label: t.label, reason: `not-clickable: ${(e as Error).message.split('\n')[0]}` });
      }
    }
    await useToggles(page, url, kept, net, actionCtx, stopAt, result);
  } finally {
    page.off('dialog', onDialog);
    await guard.remove();
  }
  return result;
}

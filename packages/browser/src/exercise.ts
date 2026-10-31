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

import type { Page } from 'playwright';
import { guardAction, type ActionContext } from '@proov/safety';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';
import { guardNetwork, type NetWatch } from './net-guard.js';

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
    if (r.width < 4 || r.height < 4 || style.visibility === 'hidden' || style.display === 'none') continue;
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') continue;
    const inForm = !!el.closest('form');
    const type = (el.getAttribute('type') ?? (el.tagName === 'BUTTON' ? 'submit' : '')).toLowerCase();
    if (inForm && type === 'submit') continue; // submits are never exercised
    const label = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    el.setAttribute('data-proov-idx', String(i));
    out.push({ idx: i, label: label || `(${el.tagName.toLowerCase()} without label)`, labelled: !!label, selector: `[data-proov-idx="${i}"]` });
    i++;
  }
  return out;
});

const watchMutations = inPage(() => {
  const w = window as unknown as { __proovMut: number; __proovObs?: MutationObserver };
  w.__proovMut = 0;
  w.__proovObs?.disconnect();
  w.__proovObs = new MutationObserver((m) => {
    w.__proovMut += m.length;
  });
  w.__proovObs.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
});
const mutationCount = inPage(() => (window as unknown as { __proovMut: number }).__proovMut);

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
const activeElement = inPage(() => document.activeElement?.outerHTML.slice(0, 80) ?? '');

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

async function clickOnce(page: Page, selector: string, startUrl: string, net: NetWatch): Promise<ClickOutcome> {
  await page.evaluate(watchMutations);
  const before = net.count;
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
  const mut = await page.evaluate(mutationCount).catch(() => 1);
  const focusAfter = await page.evaluate(activeElement).catch(() => '');
  // A click that only moves focus onto the element itself does not count as doing something.
  const focusMovedElsewhere = focusAfter !== focusBefore && !focusAfter.includes('data-proov-idx');
  const newErrors = mut > 0 ? (await errorsOn(page)).filter((e) => !errorsBefore.has(e)) : [];
  return { active: mut > 0 || net.count > before || focusMovedElsewhere, newErrors, failed, blocked };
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

  const result: ExerciseResult = { total: 0, tested: 0, skipped: [], candidates: [] };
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
        const first = await clickOnce(page, t.selector, page.url(), net);
        result.tested++;
        const failure = errorAfterClick(t.label, t.selector, first);
        if (failure) {
          const pageShot = await page.screenshot({ type: 'jpeg', quality: 70, timeout: 3000 }).catch(() => undefined);
          const found: DetectorCandidate = { ...failure, ...(pageShot ? { shot: pageShot } : {}) };
          result.candidates.push(found);
          // Once more on a freshly loaded page before it counts as a bug; seen once it stays "needs review".
          try {
            await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
            await page.waitForTimeout(500);
            tagged = await tagClickables(page);
            const same = tagged.find((x) => x.label === t.label);
            if (same && errorAfterClick(t.label, t.selector, await clickOnce(page, same.selector, page.url(), net))) found.reproductions = 2;
          } catch (e) {
            found.detail = `${found.detail} (A second try could not run: ${(e as Error).message.split('\n')[0]}.)`;
          }
        }
        if (!first.active) {
          // Reproduce once more before calling it dead.
          shot = await page.locator(t.selector).first().screenshot({ type: 'jpeg', quality: 70, timeout: 3000 }).catch(() => undefined);
          const again = await clickOnce(page, t.selector, page.url(), net)
            .then((o) => o.active)
            .catch(() => true);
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
  } finally {
    await guard.remove();
  }
  return result;
}

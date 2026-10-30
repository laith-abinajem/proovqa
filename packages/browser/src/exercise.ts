// Element-by-element exercise (page pass step 4) — safe, AI-free.
// Clicks visible non-link controls one by one and checks that each does *something*
// (DOM change, navigation, network request, focus/dialog). A control that does nothing on two
// tries is a "dead click" (Purpose oracle). Safety: the action guard skips destructive and
// submit controls, and a network guard blocks every first-party write on production, so
// exercising can never place an order, send a form or delete anything.

import type { Page, Route } from 'playwright';
import { guardAction, guardRequest, type ActionContext } from '@proov/safety';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';
import { safeRoute } from './safe-route.js';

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

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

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
const activeElement = inPage(() => document.activeElement?.outerHTML.slice(0, 80) ?? '');

async function tagClickables(page: Page): Promise<Tagged[]> {
  return page.evaluate(tagInPage);
}

async function didSomething(page: Page, selector: string, startUrl: string, net: { count: number }): Promise<boolean> {
  await page.evaluate(watchMutations);
  const before = net.count;
  const focusBefore = await page.evaluate(activeElement);
  await page.locator(selector).first().click({ timeout: 2500 });
  await page.waitForTimeout(900);
  if (page.url() !== startUrl) return true;
  const mut = await page.evaluate(mutationCount).catch(() => 1);
  const focusAfter = await page.evaluate(activeElement).catch(() => '');
  // A click that only moves focus onto the element itself does not count as doing something.
  const focusMovedElsewhere = focusAfter !== focusBefore && !focusAfter.includes('data-proov-idx');
  return mut > 0 || net.count > before || focusMovedElsewhere;
}

export async function exerciseElements(page: Page, url: string, opts: ExerciseOptions): Promise<ExerciseResult> {
  const actionCtx: ActionContext = {
    envType: opts.envType,
    permittedForms: opts.permittedForms ?? [],
    denylist: opts.denylist ?? [],
  };
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  })();

  // Network guard for the exercise phase: default-deny first-party writes on production.
  // Allowed requests go on with fallback(), not continue(), so the context's own guards still
  // see them (private addresses, and logout / data-changing links when logged in).
  const net = { count: 0 };
  const handler = (route: Route) => {
    const req = route.request();
    net.count++;
    const u = req.url();
    if (!/^https?:/i.test(u)) return route.fallback();
    const permitted = opts.permittedForms ?? [];
    if (opts.allowPrivate) {
      // Local dev: only the write rule applies (private hosts are the point of the test).
      const isWrite = !SAFE_METHODS.has(req.method().toUpperCase());
      const ok = !isWrite || opts.envType === 'test' || permitted.some((p) => new URL(u).pathname.includes(p));
      return ok ? route.fallback() : route.abort('blockedbyclient');
    }
    const d = guardRequest(
      { method: req.method(), url: u },
      { envType: opts.envType, allowedHosts: [host, new URL(u).hostname], permittedWritePatterns: permitted, safeWritePatterns: [] },
    );
    return d.allow ? route.fallback() : route.abort('blockedbyclient');
  };
  await page.route('**/*', safeRoute(handler));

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
        const active = await didSomething(page, t.selector, page.url(), net);
        result.tested++;
        if (!active) {
          // Reproduce once more before calling it dead.
          shot = await page.locator(t.selector).first().screenshot({ type: 'jpeg', quality: 70, timeout: 3000 }).catch(() => undefined);
          const again = await didSomething(page, t.selector, page.url(), net).catch(() => true);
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
    await page.unroute('**/*', handler).catch(() => {});
  }
  return result;
}

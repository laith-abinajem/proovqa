// Functions sent into the page with page.evaluate()/locator.evaluate() travel as source text.
// When this code is loaded through esbuild (tsx, which runs the API and worker), esbuild's
// keepNames wraps every named inner function as `__name(fn, "name")` — a helper that exists in
// Node but not in the page, so the call throws "ReferenceError: __name is not defined"
// (verified: the non-Latin contrast check failed that way on every page under tsx).
// inPage() rebuilds the function with a local no-op `__name` in scope, so the same source runs
// under tsx, vitest and plain tsc output. Every function passed to evaluate() goes through it
// (enforced by in-page.test.ts).

import type { Page } from 'playwright';

export function inPage<F extends (...args: never[]) => unknown>(fn: F): F {
  // The source is our own compiled code, never page input.
  return new Function(`return function () { const __name = (f) => f; return (${fn.toString()}).apply(this, arguments); };`)() as F;
}

const bodyText = inPage((): string => document.body.innerText);

/** The page's text as a person reads it (typed values are not part of it); empty when it cannot be read. */
export const pageText = (page: Page): Promise<string> => page.evaluate(bodyText).catch(() => '');

const bodyShape = inPage((): string => {
  const fields = Array.from(document.querySelectorAll<HTMLInputElement>('input:not([type="hidden"]), textarea, select'))
    .filter((el) => el.getClientRects().length > 0)
    .map((el) => [el.tagName, el.type, el.name, el.getAttribute('aria-label') ?? '', el.getAttribute('placeholder') ?? ''].join(':'));
  return [document.body.innerText, ...fields].join('\n');
});

/** The page as a person sees it: its text and the fields it shows, not what is typed in them. An empty field added (a
 *  "Tag 4" box under "Add tag") changes it, though not the text; empty when it cannot be read. */
export const pageShape = (page: Page): Promise<string> => page.evaluate(bodyShape).catch(() => '');

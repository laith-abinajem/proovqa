// Functions sent into the page travel as source text, and esbuild's keepNames wraps them in `__name`, which the page
// lacks; inPage() gives them a no-op `__name` so they run under tsx, vitest and tsc alike (in-page.test.ts enforces use).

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

import { HTMLElement, parse } from 'node-html-parser';
import type { Detector } from './types.js';

// Form/input hygiene detectable from HTML. Purpose oracle.

// Input types that "block implicit submission" in the HTML spec (text-like fields).
const IMPLICIT_SUBMIT_BLOCKERS = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'date', 'month', 'week', 'time', 'datetime-local', 'number']);

export const formsDetector: Detector = (html, ctx) => {
  const root = parse(html);
  const out = [];

  for (const form of root.querySelectorAll('form')) {
    const action = form.getAttribute('action') ?? '';
    if (ctx.url.startsWith('https://') && action.startsWith('http://')) {
      out.push({
        detector: 'forms',
        ruleId: 'sec-insecure-form-action',
        category: 'security' as const,
        severity: 'S2' as const,
        oracle: 'standards' as const,
        deterministic: true,
        title: 'Form on an https page submits to insecure http — data is sent unencrypted',
        locator: `form[action=${quoted(action)}]`,
      });
    }
    // HTML implicit submission: without a submit button, Enter still submits a form that has
    // at most one text-like field (a typical search box). With two or more, Enter does nothing —
    // unless the site's JavaScript handles it, which HTML can't show, so it is "needs review".
    const textLike = form
      .querySelectorAll('input')
      .filter((i) => IMPLICIT_SUBMIT_BLOCKERS.has((i.getAttribute('type') ?? 'text').toLowerCase())).length;
    const hasSubmit =
      form.querySelectorAll('button:not([type="button"]):not([type="reset"]),input[type="submit"],input[type="image"]').length > 0;
    if (textLike >= 2 && !hasSubmit) {
      out.push({
        detector: 'forms',
        ruleId: 'form-no-submit',
        category: 'functional' as const,
        severity: 'S4' as const,
        oracle: 'purpose' as const,
        deterministic: true,
        needsReview: true,
        title: `Form with ${textLike} text fields has no submit button — pressing Enter may not submit it`,
        locator: formLocator(form),
      });
    }
  }

  for (const input of root.querySelectorAll('input')) {
    // A field its own markup hides (a script's store, a prototype) is shown to no one; one a class or a closed tab hides may be shown later.
    if (input.hasAttribute('hidden') || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(input.getAttribute('style') ?? '')) continue;
    const name = (input.getAttribute('name') ?? '').toLowerCase();
    const type = (input.getAttribute('type') ?? 'text').toLowerCase();
    const inputmode = input.getAttribute('inputmode');
    const locator = fieldLocator(input);

    // Phone/number field that opens the wrong mobile keyboard.
    const looksNumeric = /phone|mobile|tel|جوال|هاتف|qty|quantity|zip|postal/.test(name);
    if (looksNumeric && type === 'text' && !inputmode) {
      out.push({
        detector: 'forms',
        ruleId: 'input-keyboard',
        category: 'responsive' as const,
        severity: 'S4' as const,
        oracle: 'purpose' as const,
        deterministic: true,
        title: `Field "${name}" opens the wrong mobile keyboard (type=text, no inputmode)`,
        locator,
      });
    }

    // Email field that doesn't validate format client-side.
    if (/e-?mail|بريد/.test(name) && type === 'text') {
      out.push({
        detector: 'forms',
        ruleId: 'input-email-not-typed',
        category: 'functional' as const,
        severity: 'S4' as const,
        oracle: 'purpose' as const,
        deterministic: true,
        title: `Email field "${name}" is type="text" — no format check and no email keyboard on phones`,
        locator,
      });
    }

    // Input with no accessible label. Any of these label a field: <label for>, a wrapping
    // <label>, aria-label, aria-labelledby, title. A placeholder alone is a weaker label (it
    // disappears while typing) — a note, not a bug.
    if (['hidden', 'submit', 'button', 'reset', 'image'].includes(type)) continue;
    const id = input.getAttribute('id');
    const labelled =
      !!input.closest('label') ||
      (!!id && root.querySelectorAll('label').some((l) => l.getAttribute('for') === id)) ||
      !!input.getAttribute('aria-label')?.trim() ||
      !!input.getAttribute('aria-labelledby')?.trim() ||
      !!input.getAttribute('title')?.trim();
    if (labelled) continue;
    const placeholder = input.getAttribute('placeholder')?.trim();
    out.push(
      placeholder
        ? {
            detector: 'forms',
            ruleId: 'input-placeholder-only-label',
            category: 'accessibility' as const,
            severity: 'S4' as const,
            oracle: 'standards' as const,
            deterministic: true,
            observation: true,
            title: `Field "${name || type}" is labelled only by its placeholder ("${placeholder.slice(0, 40)}") — the hint disappears while typing`,
            locator,
          }
        : {
            detector: 'forms',
            ruleId: 'input-no-label',
            category: 'accessibility' as const,
            severity: 'S3' as const,
            oracle: 'standards' as const,
            deterministic: true,
            title: `Input "${name || type}" has no label`,
            locator,
          },
    );
  }

  return out;
};

const SIMPLE_ID = /^[A-Za-z][\w-]*$/;
const quoted = (v: string) => `"${v.replace(/[\\"]/g, '\\$&')}"`;

const byId = (tag: string, id: string) => (SIMPLE_ID.test(id) ? `${tag}#${id}` : `${tag}[id=${quoted(id)}]`);
const formLocator = (form: HTMLElement) => {
  const id = form.getAttribute('id');
  return id ? byId('form', id) : 'form';
};

/** A selector that finds the field in the page. CSS matches an id or name exactly as written, so neither is lowercased. */
function fieldLocator(input: HTMLElement): string {
  const id = input.getAttribute('id');
  if (id) return byId('', id);
  const name = input.getAttribute('name');
  if (name) return `input[name=${quoted(name)}]`;
  const parts: string[] = [];
  for (let el: HTMLElement | null = input; el?.tagName && el.tagName !== 'HTML'; el = el.parentNode) {
    const elId = el.getAttribute('id');
    if (elId && SIMPLE_ID.test(elId)) {
      parts.unshift(`#${elId}`);
      break;
    }
    const tag = el.tagName;
    const same = (el.parentNode?.childNodes ?? []).filter((c): c is HTMLElement => c instanceof HTMLElement && c.tagName === tag);
    parts.unshift(same.length > 1 ? `${tag.toLowerCase()}:nth-of-type(${same.indexOf(el) + 1})` : tag.toLowerCase());
  }
  return parts.join(' > ');
}

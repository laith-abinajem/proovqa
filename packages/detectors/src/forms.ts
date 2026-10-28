import { parse } from 'node-html-parser';
import type { Detector } from './types.js';

// Form/input hygiene detectable from HTML. Purpose oracle.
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
        locator: `form[action="${action}"]`,
      });
    }
    const hasFields = form.querySelectorAll('input:not([type="hidden"]),textarea,select').length > 0;
    const hasSubmit =
      form.querySelectorAll('button:not([type="button"]):not([type="reset"]),input[type="submit"],input[type="image"]').length > 0;
    if (hasFields && !hasSubmit) {
      out.push({
        detector: 'forms',
        ruleId: 'form-no-submit',
        category: 'functional' as const,
        severity: 'S4' as const,
        oracle: 'purpose' as const,
        deterministic: true,
        title: 'Form has fields but no submit button (keyboard users cannot submit it with Enter)',
        locator: 'form',
      });
    }
  }

  for (const input of root.querySelectorAll('input')) {
    const name = (input.getAttribute('name') ?? '').toLowerCase();
    const type = (input.getAttribute('type') ?? 'text').toLowerCase();
    const inputmode = input.getAttribute('inputmode');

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
        locator: `input[name="${name}"]`,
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
        locator: `input[name="${name}"]`,
      });
    }

    // Input with no associated label (a11y + usability).
    const id = input.getAttribute('id');
    const wrappedByLabel = input.closest('label');
    const hasFor = id ? root.querySelector(`label[for="${id}"]`) : null;
    const ariaLabel = input.getAttribute('aria-label');
    if (type !== 'hidden' && type !== 'submit' && type !== 'button' && !wrappedByLabel && !hasFor && !ariaLabel) {
      out.push({
        detector: 'forms',
        ruleId: 'input-no-label',
        category: 'accessibility' as const,
        severity: 'S3' as const,
        oracle: 'standards' as const,
        deterministic: true,
        title: `Input "${name || type}" has no label`,
        locator: `input[name="${name}"]`,
      });
    }
  }

  return out;
};

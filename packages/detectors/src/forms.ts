import { parse } from 'node-html-parser';
import type { Detector } from './types.js';

// Form/input hygiene detectable from HTML. Purpose oracle.
export const formsDetector: Detector = (html) => {
  const root = parse(html);
  const out = [];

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

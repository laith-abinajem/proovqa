// Describe an element so it can be found again, and find it again: the chain goes from what a
// person sees (role and accessible name) to what developers keep stable (test id, label,
// placeholder), to its text, and to a CSS path only as a last resort.

import { inPage } from '@proov/browser';
import type { Locator, Page } from 'playwright';
import type { Target } from './flow.js';

/** The element at a point (or the focused one), climbed to its control, described as a Target. */
export const describeElement = inPage((at: { x: number; y: number } | null): (Target & { editable: boolean; password: boolean }) | null => {
  let el = (at ? document.elementFromPoint(at.x, at.y) : document.activeElement) as HTMLElement | null;
  if (!el || el === document.body) return null;
  const control = el.closest(
    'a[href], button, input, select, textarea, summary, label, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="radio"], [role="option"], [role="switch"], [contenteditable="true"]',
  ) as HTMLElement | null;
  if (control) el = control;
  // A click on a label means its field.
  if (el.tagName === 'LABEL') {
    const forField = (el as HTMLLabelElement).control as HTMLElement | null;
    if (forField) el = forField;
  }
  const tag = el.tagName.toLowerCase();
  const type = ((el as HTMLInputElement).type || '').toLowerCase();
  const implicit =
    tag === 'a'
      ? 'link'
      : tag === 'button' || tag === 'summary' || (tag === 'input' && ['button', 'submit', 'reset', 'image'].includes(type))
        ? 'button'
        : tag === 'input' && type === 'checkbox'
          ? 'checkbox'
          : tag === 'input' && type === 'radio'
            ? 'radio'
            : tag === 'select'
              ? 'combobox'
              : tag === 'textarea' || (tag === 'input' && !['hidden', 'file', 'range', 'color'].includes(type))
                ? 'textbox'
                : '';
  const role = el.getAttribute('role') || implicit;
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  // A label's own words: a field placed inside its label would bring its options' text along.
  const labelEl = (el as HTMLInputElement).labels?.[0];
  const labelCopy = labelEl ? (labelEl.cloneNode(true) as HTMLElement) : null;
  labelCopy?.querySelectorAll('input, select, textarea, button').forEach((n) => n.remove());
  const label = clean(labelCopy?.textContent);
  const aria = clean(el.getAttribute('aria-label'));
  const text = clean(el.textContent);
  const value = tag === 'input' && ['button', 'submit', 'reset'].includes(type) ? clean((el as HTMLInputElement).value) : '';
  const name = aria || label || value || (role === 'textbox' || role === 'combobox' ? '' : text);
  const css = (() => {
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) return `#${el.id}`;
    const parts: string[] = [];
    let n: Element | null = el;
    for (let depth = 0; n && n !== document.body && depth < 5; depth++) {
      const t: string = n.tagName.toLowerCase();
      const parent: Element | null = n.parentElement;
      const same = parent ? Array.from(parent.children).filter((c) => c.tagName === n!.tagName) : [];
      parts.unshift(same.length > 1 ? `${t}:nth-of-type(${same.indexOf(n) + 1})` : t);
      if ((n as HTMLElement).id && /^[A-Za-z][\w-]*$/.test((n as HTMLElement).id)) {
        parts[0] = `#${(n as HTMLElement).id}`;
        break;
      }
      n = parent;
    }
    return parts.join(' > ');
  })();
  const out: Target & { editable: boolean; password: boolean } = {
    css,
    editable: role === 'textbox' || el.isContentEditable,
    password: tag === 'input' && type === 'password',
  };
  if (role) out.role = role;
  if (name) out.name = name;
  const testId = el.getAttribute('data-testid') || el.getAttribute('data-test') || el.getAttribute('data-cy');
  if (testId) out.testId = testId;
  if (label) out.label = label;
  const placeholder = clean(el.getAttribute('placeholder'));
  if (placeholder) out.placeholder = placeholder;
  if (!name && text) out.text = text;
  return out;
});

/** The ways to find the target, most stable first. */
export function candidates(page: Page, t: Target): Locator[] {
  const out: Locator[] = [];
  if (t.testId) out.push(page.getByTestId(t.testId));
  if (t.role && t.name) out.push(page.getByRole(t.role as Parameters<Page['getByRole']>[0], { name: t.name, exact: true }));
  if (t.label) out.push(page.getByLabel(t.label, { exact: true }));
  if (t.placeholder) out.push(page.getByPlaceholder(t.placeholder, { exact: true }));
  if (t.text) out.push(page.getByText(t.text, { exact: true }));
  if (t.css) out.push(page.locator(t.css));
  return out;
}

/** The first way that finds exactly one visible element, or null. */
export async function locate(page: Page, t: Target, timeoutMs = 8000): Promise<Locator | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    for (const l of candidates(page, t)) {
      const shown: Locator[] = [];
      for (const one of await l.all().catch((): Locator[] => [])) if (await one.isVisible().catch(() => false)) shown.push(one);
      if (shown.length === 1) return shown[0]!;
    }
    if (Date.now() > deadline) return null;
    await page.waitForTimeout(300);
  }
}

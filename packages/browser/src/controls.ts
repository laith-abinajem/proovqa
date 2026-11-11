// The buttons, links and fields a visitor sees on a page, by their labels: measured at the
// iPhone and laptop sizes by the responsive check, so the same page in Safari's engine and
// Firefox can be compared with Chrome — a control Chrome shows that another engine does not is
// the most common kind of report in the public site-breakage tracker Proov learned from
// (docs/research/public-issues).

import { inPage } from './in-page.js';

/** Labels of the visible controls (text, aria-label, value, placeholder or title), once each. */
export const visibleControls = inPage((): string[] => {
  const out = new Set<string>();
  const all = document.querySelectorAll<HTMLElement>('a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"]');
  for (const el of Array.from(all)) {
    if (out.size >= 300) break;
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    if (r.width < 2 || r.height < 2 || !el.checkVisibility() || st.visibility !== 'visible' || Number(st.opacity) < 0.1) continue;
    const input = el as HTMLInputElement;
    const label = (el.getAttribute('aria-label') || el.innerText || (input.type === 'submit' || input.type === 'button' ? input.value : '') || input.placeholder || el.title || '').trim().replace(/\s+/g, ' ');
    if (label.length >= 2 && label.length <= 40 && !/^\d+$/.test(label)) out.add(label);
  }
  return [...out];
});

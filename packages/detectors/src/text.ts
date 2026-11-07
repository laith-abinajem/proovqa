import type { HTMLElement } from 'node-html-parser';

/** An element's words as a person reads them: two table cells are two words, where `.text` glues them. */
export function wordsOf(node: HTMLElement): string {
  return node.childNodes.map((c) => (c.nodeType === 3 ? c.text : c.nodeType === 1 ? wordsOf(c as HTMLElement) : '')).join(' ');
}

/** Latin digits and separators, so ١٢٠٫٥٠ and ۱۲۰٫۵۰ read as 120.50. */
export const latinDigits = (s: string) =>
  s
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\u066b/g, '.')
    .replace(/\u066c/g, ',');

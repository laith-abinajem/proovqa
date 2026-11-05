import type { HTMLElement } from 'node-html-parser';

/** An element's words as a person reads them: two table cells are two words, where `.text` glues them. */
export function wordsOf(node: HTMLElement): string {
  return node.childNodes.map((c) => (c.nodeType === 3 ? c.text : c.nodeType === 1 ? wordsOf(c as HTMLElement) : '')).join(' ');
}

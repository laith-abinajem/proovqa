// A recorded flow: what the site's owner did on their site, step by step, with each element
// described so it can be found again after the page changes (rulebook: locator chain — role and
// name first, then test id, label, placeholder, text, and CSS last). Assertions are the owner's
// own: "this text is shown", "the address contains …". No passwords are ever stored: a flow that
// needs a login starts logged in as one of the site's saved test accounts.

/** How to find an element again, most stable first. */
export interface Target {
  role?: string;
  name?: string;
  testId?: string;
  label?: string;
  placeholder?: string;
  text?: string;
  css: string;
}

export type FlowStep =
  | { kind: 'goto'; url: string }
  | { kind: 'click'; target: Target }
  | { kind: 'fill'; target: Target; value: string }
  | { kind: 'select'; target: Target; value: string }
  | { kind: 'press'; key: 'Enter' | 'Tab' | 'Escape' }
  | { kind: 'expect-text'; text: string }
  | { kind: 'expect-url'; contains: string }
  /** These texts are shown in this order: for a sort. */
  | { kind: 'expect-order'; texts: string[] }
  /** The page's text changed after the last action: for a filter or a toggle whose result is not known. */
  | { kind: 'expect-change' }
  /** Reads a field's value and keeps it in the replay: a model never sees it. */
  | { kind: 'remember'; target: Target }
  /** The value last remembered is still shown: for what must survive a save. */
  | { kind: 'expect-remembered' };

export interface Flow {
  name: string;
  /** Start logged in as this saved test account (none = as a visitor). */
  role?: string;
  /** The page the flow starts on. */
  startUrl: string;
  steps: FlowStep[];
}

/** One line a person can read: 'Click button "Add to cart"'. */
export function describeStep(s: FlowStep): string {
  const what = (t: Target) => (t.name ? `${t.role ?? 'element'} "${t.name}"` : t.label ? `field "${t.label}"` : t.placeholder ? `field "${t.placeholder}"` : t.text ? `"${t.text}"` : t.css);
  switch (s.kind) {
    case 'goto':
      return `Open ${s.url}`;
    case 'click':
      return `Click ${what(s.target)}`;
    case 'fill':
      return `Type "${s.value}" into ${what(s.target)}`;
    case 'select':
      return `Choose "${s.value}" in ${what(s.target)}`;
    case 'press':
      return `Press ${s.key}`;
    case 'expect-text':
      return `Check "${s.text}" is shown`;
    case 'expect-url':
      return `Check the address contains "${s.contains}"`;
    case 'expect-order':
      return `Check ${s.texts.map((t) => `"${t}"`).join(', then ')} are shown in this order`;
    case 'expect-change':
      return 'Check the page changed after the last step';
    case 'remember':
      return `Remember the value of ${what(s.target)}`;
    case 'expect-remembered':
      return 'Check the remembered value is still shown';
  }
}

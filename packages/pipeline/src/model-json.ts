// Reading a model's JSON reply: it may wrap it in prose or a code fence, or write it twice after
// correcting itself, which one greedy match across the reply cannot parse.

function closingBrace(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

function parsed(candidate: string): Record<string, unknown> | null {
  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** The reply's last complete JSON object, as a model that corrects itself ends with its answer; null when it has none. */
export function jsonFromModel(text: string): Record<string, unknown> | null {
  let last: Record<string, unknown> | null = null;
  for (let at = text.indexOf('{'); at >= 0; ) {
    const end = closingBrace(text, at);
    const object = end < 0 ? null : parsed(text.slice(at, end + 1));
    if (object) last = object;
    at = text.indexOf('{', object ? end + 1 : at + 1);
  }
  return last;
}

/** Text from outside, made safe inside a data tag: it cannot close the tag and speak as Proov. */
export const asData = (text: string) => text.replace(/<(\/?)(ticket|summary|diff|impact|routes|endpoints|graphql|change|test|outline|answer|check|done|pages|screen|clickable|known|tested|finding|lesson|address)\b/gi, '< $1$2');

/** A finding as a model reads it: its fields inside a <finding> tag that its text cannot close. */
export function findingAsData(f: { title: string; category: string; severity: string; steps: string[]; expected: string; actual: string }, severityLabel = 'Severity'): string {
  const fields = [`Title: ${f.title}`, `Area: ${f.category}`, `${severityLabel}: ${f.severity}`, `Steps: ${f.steps.join(' | ')}`, `Expected: ${f.expected}`, `Actual: ${f.actual}`];
  return `<finding>\n${asData(fields.join('\n'))}\n</finding>`;
}

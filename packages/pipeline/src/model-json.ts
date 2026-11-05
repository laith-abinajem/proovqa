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

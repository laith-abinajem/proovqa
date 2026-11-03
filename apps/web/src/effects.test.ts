// An effect's return value is its cleanup, so an arrow with an expression body hands React that
// value; Chrome's scrollIntoView returns a Promise, and closing the screen then crashed it.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('.', import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );
}

describe('effects', () => {
  it('every useEffect / useLayoutEffect callback has a block body, so it returns only what it means to', () => {
    const bad: string[] = [];
    for (const file of sources(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/use(?:Layout)?Effect\(\s*(?:async\s*)?\(\)\s*=>(?!\s*\{)/g)) {
        bad.push(`${file.slice(SRC.length)}:${text.slice(0, m.index).split('\n').length}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

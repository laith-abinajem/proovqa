import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { inPage } from './in-page.js';
import { BrowserSession } from './session.js';

const srcDir = fileURLToPath(new URL('.', import.meta.url));
const SENDS_CODE = /\b(evaluate|evaluateHandle|evaluateAll|\$eval|\$\$eval|waitForFunction|addInitScript)\(\s*/;

/** Every package and app source file, read as text: any of them can send code into a page. */
function allSources(): { file: string; src: string }[] {
  const root = `${srcDir}../../../`;
  const out: { file: string; src: string }[] = [];
  for (const area of ['packages', 'apps']) {
    for (const name of readdirSync(root + area)) {
      const dir = `${root}${area}/${name}/src/`;
      if (name === 'web' || !existsSync(dir)) continue;
      for (const entry of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
        if (entry.endsWith('.ts') && !entry.endsWith('.test.ts')) out.push({ file: `${area}/${name}/src/${entry}`, src: readFileSync(dir + entry, 'utf8') });
      }
    }
  }
  return out;
}

/** Sent as plain text, which keepNames never rewrites: the axe library's own source. */
const TEXT_SOURCES = new Set(['AXE_SOURCE']);
/** Writes customers' Playwright tests as text: the code in it runs in their project, not here. */
const WRITES_TESTS_ONLY = 'packages/pipeline/src/playwright-export.ts';

/** Each place code goes into a page without inPage: an inline callback, or a plain named function. */
function offendersIn(sources: { file: string; src: string }[]): string[] {
  const wrapped = new Set(sources.flatMap(({ src }) => [...src.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*inPage\(/g)].map((m) => m[1]!)));
  const offenders: string[] = [];
  for (const { file, src } of sources) {
    if (file === WRITES_TESTS_ONLY) continue;
    src.split('\n').forEach((line, i) => {
      const call = SENDS_CODE.exec(line);
      if (!call) return;
      const arg = line.slice(call.index + call[0].length);
      const inline = /^(async\s*)?(\(|function\b|[A-Za-z_$][\w$]*\s*=>)/.test(arg);
      const named = /^([A-Za-z_$][\w$]*)\s*[,)]/.exec(arg)?.[1];
      if (inline || (named && !wrapped.has(named) && !TEXT_SOURCES.has(named))) offenders.push(`${file}:${i + 1}: ${line.trim()}`);
    });
  }
  return offenders;
}

describe('inPage', () => {
  it('every function sent into the page goes through inPage, in every package', () => {
    const sources = allSources();
    expect(sources.length).toBeGreaterThan(100);
    expect(offendersIn(sources)).toEqual([]);
  });

  it('the check catches an inline callback and a plain named function; a wrapped one and text pass', () => {
    const named = 'function inspect(n) { return n; }\nawait el.evaluate(inspect, false);';
    expect(offendersIn([{ file: 'a.ts', src: named }])).toEqual(['a.ts:2: await el.evaluate(inspect, false);']);
    expect(offendersIn([{ file: 'a.ts', src: 'await page.evaluate(() => 1);' }])).toEqual(['a.ts:1: await page.evaluate(() => 1);']);
    expect(offendersIn([{ file: 'a.ts', src: 'const inspect = inPage((n) => n);\nawait el.evaluate(inspect, false);\nawait page.evaluate(AXE_SOURCE);' }])).toEqual([]);
  });

  it('runs code that esbuild keepNames rewrote with __name() calls', async () => {
    // What tsx produces for `(x) => { const twice = (n) => n * 2; return twice(x); }`.
    const compiled = new Function('x', 'const twice = __name((n) => n * 2, "twice"); return twice(x);') as (x: number) => number;
    const s = new BrowserSession();
    await s.open();
    try {
      const ctx = await s.newContext({ allowPrivate: true });
      const page = await ctx.newPage();
      await page.setContent('<p>hi</p>');
      await expect(page.evaluate(compiled, 21)).rejects.toThrow('__name');
      expect(await page.evaluate(inPage(compiled), 21)).toBe(42);
      // No global leaks into the site under test.
      expect(await page.evaluate(inPage(() => typeof (window as unknown as { __name?: unknown }).__name))).toBe('undefined');
      await ctx.close();
    } finally {
      await s.close();
    }
  }, 60_000);
});

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { inPage } from './in-page.js';
import { BrowserSession } from './session.js';

const srcDir = fileURLToPath(new URL('.', import.meta.url));

describe('inPage', () => {
  it('every function sent into the page goes through inPage (no inline evaluate callbacks)', () => {
    const offenders: string[] = [];
    for (const f of readdirSync(srcDir)) {
      if (!f.endsWith('.ts') || f.endsWith('.test.ts')) continue;
      const src = readFileSync(srcDir + f, 'utf8');
      src.split('\n').forEach((line, i) => {
        if (/\b(evaluate|evaluateHandle|evaluateAll|\$eval|\$\$eval|waitForFunction|addInitScript)\(\s*(async\s*)?(\(|function\b|[A-Za-z_$][\w$]*\s*=>)/.test(line)) {
          offenders.push(`${f}:${i + 1}: ${line.trim()}`);
        }
      });
    }
    expect(offenders).toEqual([]);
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

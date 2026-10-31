import { describe, expect, it } from 'vitest';
import { toCssVars, toStylesheet, tokens } from './index.js';

describe('design tokens', () => {
  it('exposes severity, verdict and theme colours', () => {
    expect(tokens.severity.s1).toMatch(/^#/);
    expect(tokens.verdict.ready).toMatch(/^#/);
    expect(tokens.theme.dark.bg).toBe('#000000');
  });

  it('builds CSS variables named by purpose', () => {
    const v = toCssVars('dark');
    expect(v['--text']).toBe('#fafafa');
    expect(v['--severity-s1']).toBe(tokens.severity.s1);
    expect(v['--verdict-not-ready']).toBe(tokens.verdict.notReady);
  });

  it('quiet text stays readable: muted and faint reach 4.5:1 (WCAG AA) on every surface, in both themes', () => {
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    };
    const ratio = (a: string, b: string) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    };
    for (const t of [tokens.theme.dark, tokens.theme.light]) {
      for (const bg of [t.bg, t.surface, t.raised]) {
        expect(ratio(t.textMuted, bg)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(t.textFaint, bg)).toBeGreaterThanOrEqual(4.5);
      }
      // Faint stays quieter than muted, so the two still read as two levels.
      expect(ratio(t.textMuted, t.bg)).toBeGreaterThan(ratio(t.textFaint, t.bg));
    }
  });

  it('renders a stylesheet with dark root and light override', () => {
    const css = toStylesheet();
    expect(css).toContain(':root{');
    expect(css).toContain(':root[data-theme="light"]');
    expect(css).toContain('--text: #fafafa;');
  });
});

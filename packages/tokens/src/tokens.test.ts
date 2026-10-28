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

  it('renders a stylesheet with dark root and light override', () => {
    const css = toStylesheet();
    expect(css).toContain(':root{');
    expect(css).toContain(':root[data-theme="light"]');
    expect(css).toContain('--text: #fafafa;');
  });
});

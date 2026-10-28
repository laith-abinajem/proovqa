import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasAiKey, loadConfig } from './index.js';

afterEach(() => vi.resetModules());

describe('loadConfig', () => {
  it('applies local defaults for an empty env', () => {
    const cfg = loadConfig({});
    expect(cfg.DATABASE_URL).toContain('5433');
    expect(cfg.SMTP_PORT).toBe(1025);
    expect(hasAiKey(cfg)).toBe(false);
  });
});

describe('hasAiKey', () => {
  it('detects a real key vs the stub', () => {
    expect(hasAiKey({ ...loadConfig({}), ANTHROPIC_API_KEY: 'sk-ant-abcdefghijklmnop' })).toBe(true);
  });
});

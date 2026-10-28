import { describe, expect, it } from 'vitest';
import { hasAiKey, loadConfig, parseDotEnv } from './index.js';

describe('parseDotEnv', () => {
  it('parses KEY=VALUE lines, skips comments, strips quotes', () => {
    expect(parseDotEnv('# c\nA=1\nB="two words"\n\nC=x=y')).toEqual({ A: '1', B: 'two words', C: 'x=y' });
  });
});

describe('loadConfig', () => {
  it('applies local defaults for an empty env', () => {
    const cfg = loadConfig({});
    expect(cfg.DATABASE_URL).toContain('5433');
    expect(cfg.SMTP_PORT).toBe(1025);
    expect(cfg.EMBEDDED_WORKER).toBe(true);
    expect(cfg.LOCAL_DEV_TRUST_TARGETS).toBe(false);
    expect(hasAiKey(cfg)).toBe(false);
  });

  it('parses boolean env strings', () => {
    expect(loadConfig({ LOCAL_DEV_TRUST_TARGETS: 'true' }).LOCAL_DEV_TRUST_TARGETS).toBe(true);
    expect(loadConfig({ EMBEDDED_WORKER: '0' }).EMBEDDED_WORKER).toBe(false);
  });

  it('refuses dev trust in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', LOCAL_DEV_TRUST_TARGETS: 'true' })).toThrow(/production/);
  });
});

describe('hasAiKey', () => {
  it('detects a real key vs the stub', () => {
    expect(hasAiKey({ ...loadConfig({}), ANTHROPIC_API_KEY: 'sk-ant-abcdefghijklmnop' })).toBe(true);
  });
});

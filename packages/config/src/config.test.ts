import { describe, expect, it } from 'vitest';
import { hasAiKey, inboxUrl, isFounder, loadConfig, parseDotEnv } from './index.js';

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
  it('uses the local Mailpit as the test inbox in development only', () => {
    expect(inboxUrl(loadConfig({}))).toBe('http://localhost:8025');
    expect(inboxUrl(loadConfig({ NODE_ENV: 'production', SHARE_SECRET: 'x'.repeat(40), VAULT_KEY: 'k'.repeat(40) }))).toBeNull();
    expect(inboxUrl(loadConfig({ INBOX_URL: 'https://inbox.internal.test' }))).toBe('https://inbox.internal.test');
  });
  it('refuses the dev vault key in production and accepts a real one', () => {
    const share = 'x'.repeat(40);
    expect(() => loadConfig({ NODE_ENV: 'production', SHARE_SECRET: share })).toThrow(/VAULT_KEY/);
    expect(loadConfig({ NODE_ENV: 'production', SHARE_SECRET: share, VAULT_KEY: 'k'.repeat(40) }).VAULT_KEY).toHaveLength(40);
  });
});

describe('hasAiKey', () => {
  it('detects a real key vs the stub', () => {
    expect(hasAiKey({ ...loadConfig({}), ANTHROPIC_API_KEY: 'sk-ant-abcdefghijklmnop' })).toBe(true);
  });
});

describe('isFounder', () => {
  it('matches a listed email without case or spaces; nobody is a founder by default', () => {
    const cfg = { ...loadConfig({}), FOUNDER_EMAILS: ' Ada@Proov.test , sam@proov.test' };
    expect(isFounder(cfg, 'ada@proov.test')).toBe(true);
    expect(isFounder(cfg, 'SAM@proov.test ')).toBe(true);
    expect(isFounder(cfg, 'eve@proov.test')).toBe(false);
    expect(isFounder(cfg, '')).toBe(false);
    expect(isFounder(cfg, null)).toBe(false);
    expect(isFounder(loadConfig({}), 'ada@proov.test')).toBe(false);
  });
});

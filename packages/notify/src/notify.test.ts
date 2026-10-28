import { describe, expect, it } from 'vitest';
import { createNotifier, isEmail, isSlackWebhook } from './index.js';

describe('notify', () => {
  it('accepts only Slack incoming-webhook URLs', () => {
    expect(isSlackWebhook('https://hooks.slack.com/services/T000/B000/XXXX')).toBe(true);
    expect(isSlackWebhook('http://hooks.slack.com/services/T000/B000/XXXX')).toBe(false);
    expect(isSlackWebhook('https://evil.example/services/x')).toBe(false);
    expect(isSlackWebhook('https://hooks.slack.com.evil.example/services/x')).toBe(false);
    expect(isSlackWebhook('not a url')).toBe(false);
  });

  it('validates email addresses', () => {
    expect(isEmail('owner@shop.sa')).toBe(true);
    expect(isEmail('a@b')).toBe(false);
    expect(isEmail('x <y@z.com>')).toBe(false);
  });

  it('posts Slack messages as JSON and surfaces failures', async () => {
    const calls: { url: string; body: string }[] = [];
    const ok = createNotifier({
      smtpHost: 'localhost',
      smtpPort: 1025,
      from: 'Proov <a@b.co>',
      fetchImpl: (async (url: string, init: RequestInit) => {
        calls.push({ url, body: String(init.body) });
        return new Response('ok', { status: 200 });
      }) as unknown as typeof fetch,
    });
    await ok.slack('https://hooks.slack.com/services/T/B/X', 'hello');
    expect(JSON.parse(calls[0]!.body)).toEqual({ text: 'hello' });

    const bad = createNotifier({
      smtpHost: 'localhost',
      smtpPort: 1025,
      from: 'Proov <a@b.co>',
      fetchImpl: (async () => new Response('no', { status: 404 })) as unknown as typeof fetch,
    });
    await expect(bad.slack('https://hooks.slack.com/services/T/B/X', 'x')).rejects.toThrow('404');
    await expect(bad.slack('https://example.com/hook', 'x')).rejects.toThrow('Slack');
  });

  it('refuses to email an invalid address', async () => {
    const n = createNotifier({ smtpHost: 'localhost', smtpPort: 1025, from: 'Proov <a@b.co>' });
    await expect(n.email({ to: 'nope', subject: 's', text: 't' })).rejects.toThrow('invalid email');
  });
});

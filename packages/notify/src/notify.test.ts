import { describe, expect, it } from 'vitest';
import { createNotifier, isEmail, isSlackWebhook, isTeamsWebhook } from './index.js';

describe('notify', () => {
  it('accepts only Slack incoming-webhook URLs', () => {
    expect(isSlackWebhook('https://hooks.slack.com/services/T000/B000/XXXX')).toBe(true);
    expect(isSlackWebhook('http://hooks.slack.com/services/T000/B000/XXXX')).toBe(false);
    expect(isSlackWebhook('https://evil.example/services/x')).toBe(false);
    expect(isSlackWebhook('https://hooks.slack.com.evil.example/services/x')).toBe(false);
    expect(isSlackWebhook('not a url')).toBe(false);
  });

  it('accepts only Microsoft Teams Workflows webhook URLs', () => {
    expect(isTeamsWebhook('https://default0a1b2c.3d.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/abc123/triggers/manual/paths/invoke?api-version=1&sig=x')).toBe(true);
    expect(isTeamsWebhook('https://prod-12.westeurope.logic.azure.com:443/workflows/abc123/triggers/manual/paths/invoke?api-version=2016-06-01&sig=x')).toBe(true);
    // Retired Office 365 connector webhooks, look-alike hosts, plain http, other paths.
    expect(isTeamsWebhook('https://contoso.webhook.office.com/webhookb2/abc/IncomingWebhook/def/ghi')).toBe(false);
    expect(isTeamsWebhook('https://api.powerplatform.com.evil.example/workflows/x')).toBe(false);
    expect(isTeamsWebhook('http://prod-12.westeurope.logic.azure.com/workflows/x')).toBe(false);
    expect(isTeamsWebhook('https://prod-12.westeurope.logic.azure.com/other')).toBe(false);
    expect(isTeamsWebhook('not a url')).toBe(false);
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

  it('posts Teams messages as an Adaptive Card, one block per line, and surfaces failures', async () => {
    const calls: { url: string; body: string }[] = [];
    const n = createNotifier({
      smtpHost: 'localhost',
      smtpPort: 1025,
      from: 'Proov <a@b.co>',
      fetchImpl: (async (url: string, init: RequestInit) => {
        calls.push({ url, body: String(init.body) });
        return new Response('', { status: url.includes('broken') ? 400 : 202 });
      }) as unknown as typeof fetch,
    });
    const hook = 'https://prod-12.westeurope.logic.azure.com/workflows/abc/triggers/manual/paths/invoke';
    await n.teams(hook, 'shop.sa: 1 new bug', 'Verdict: not ready\n\n- Checkout does nothing');
    expect(JSON.parse(calls[0]!.body)).toEqual({
      type: 'message',
      attachments: [
        {
          contentType: 'application/vnd.microsoft.card.adaptive',
          content: {
            $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
            type: 'AdaptiveCard',
            version: '1.2',
            body: [
              { type: 'TextBlock', text: 'shop.sa: 1 new bug', weight: 'Bolder', size: 'Medium', wrap: true },
              { type: 'TextBlock', text: 'Verdict: not ready', wrap: true, spacing: 'None' },
              { type: 'TextBlock', text: ' ', wrap: true, spacing: 'None' },
              { type: 'TextBlock', text: '- Checkout does nothing', wrap: true, spacing: 'None' },
            ],
          },
        },
      ],
    });
    await expect(n.teams(`${hook}-broken`, 't', 'x')).rejects.toThrow('Teams webhook returned 400');
    await expect(n.teams('https://contoso.webhook.office.com/webhookb2/x', 't', 'x')).rejects.toThrow('Teams Workflows');
  });

  it('refuses to email an invalid address', async () => {
    const n = createNotifier({ smtpHost: 'localhost', smtpPort: 1025, from: 'Proov <a@b.co>', fetchImpl: fetch });
    await expect(n.email({ to: 'nope', subject: 's', text: 't' })).rejects.toThrow('invalid email');
  });
});

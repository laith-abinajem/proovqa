// Outbound notifications: email (SMTP — Mailpit locally), Slack incoming webhooks and Microsoft
// Teams Workflows webhooks.
// Kept behind a small interface so the pipeline never depends on a mail library.

import nodemailer from 'nodemailer';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface Notifier {
  email(msg: EmailMessage): Promise<void>;
  slack(webhookUrl: string, text: string): Promise<void>;
  teams(webhookUrl: string, title: string, text: string): Promise<void>;
}

/** Only real Slack incoming-webhook URLs are accepted (no arbitrary outbound requests). */
export function isSlackWebhook(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'hooks.slack.com' && u.pathname.startsWith('/services/');
  } catch {
    return false;
  }
}

/** Only Microsoft Teams Workflows webhook URLs are accepted: Power Automate's
 *  `<env>.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/…` and the
 *  older `prod-NN.<region>.logic.azure.com/workflows/…`. Office 365 connector webhooks were retired
 *  in May 2026 (learn.microsoft.com: "Create an Incoming Webhook", updated 2026-10-28). */
export function isTeamsWebhook(url: string): boolean {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    const microsoft = ['.api.powerplatform.com', '.logic.azure.com'].some((d) => host.endsWith(d));
    return u.protocol === 'https:' && microsoft && u.pathname.includes('/workflows/');
  } catch {
    return false;
  }
}

/** Teams rejects messages over 28 KB; the card keeps well under it. */
const TEAMS_TEXT_LIMIT = 20_000;

/** The Adaptive Card message a Teams Workflows webhook posts (one text block per line). */
export function teamsMessage(title: string, text: string): Record<string, unknown> {
  const lines = text.slice(0, TEAMS_TEXT_LIMIT).split('\n');
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.2',
          body: [
            { type: 'TextBlock', text: title, weight: 'Bolder', size: 'Medium', wrap: true },
            ...lines.map((l) => ({ type: 'TextBlock', text: l || ' ', wrap: true, spacing: 'None' })),
          ],
        },
      },
    ],
  };
}

export function isEmail(s: string): boolean {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);
}

/** `fetchImpl` sends webhooks: the caller gives one that reaches only public addresses (the guarded fetch). */
export function createNotifier(opts: { smtpHost: string; smtpPort: number; from: string; fetchImpl: typeof fetch }): Notifier {
  // A mail server that stops answering gets seconds, not nodemailer's default minutes.
  const transport = nodemailer.createTransport({ host: opts.smtpHost, port: opts.smtpPort, secure: opts.smtpPort === 465, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 });
  /** A webhook gets 15 s to answer. */
  const post = (url: string, body: unknown) => doFetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  const doFetch = opts.fetchImpl;
  return {
    async email(msg) {
      if (!isEmail(msg.to)) throw new Error(`invalid email address: ${msg.to}`);
      await transport.sendMail({ from: opts.from, to: msg.to, subject: msg.subject, text: msg.text, ...(msg.html ? { html: msg.html } : {}) });
    },
    async slack(webhookUrl, text) {
      if (!isSlackWebhook(webhookUrl)) throw new Error('not a Slack incoming-webhook URL');
      const res = await post(webhookUrl, { text });
      if (!res.ok) throw new Error(`Slack webhook returned ${res.status}`);
    },
    async teams(webhookUrl, title, text) {
      if (!isTeamsWebhook(webhookUrl)) throw new Error('not a Microsoft Teams Workflows webhook URL');
      const res = await post(webhookUrl, teamsMessage(title, text));
      if (!res.ok) throw new Error(`Teams webhook returned ${res.status}`);
    },
  };
}

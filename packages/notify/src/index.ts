// Outbound notifications: email (SMTP — Mailpit locally) and Slack incoming webhooks.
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

export function isEmail(s: string): boolean {
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);
}

export function createNotifier(opts: { smtpHost: string; smtpPort: number; from: string; fetchImpl?: typeof fetch }): Notifier {
  const transport = nodemailer.createTransport({ host: opts.smtpHost, port: opts.smtpPort, secure: opts.smtpPort === 465 });
  const doFetch = opts.fetchImpl ?? fetch;
  return {
    async email(msg) {
      if (!isEmail(msg.to)) throw new Error(`invalid email address: ${msg.to}`);
      await transport.sendMail({ from: opts.from, to: msg.to, subject: msg.subject, text: msg.text, ...(msg.html ? { html: msg.html } : {}) });
    },
    async slack(webhookUrl, text) {
      if (!isSlackWebhook(webhookUrl)) throw new Error('not a Slack incoming-webhook URL');
      const res = await doFetch(webhookUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
      if (!res.ok) throw new Error(`Slack webhook returned ${res.status}`);
    },
  };
}

// Test inbox — reads the sign-in emails (one-time codes, magic links) a site sends to a test
// account's Proov address. Locally the inbox is Mailpit (docker compose); when hosted, an
// inbound-mail service feeds the same interface. Email content is untrusted data: a code is only
// typed into the site's own code field, and a link is only opened when it points at the site
// itself. A used email is deleted — it belongs to the customer's test account.

export interface InboxMessage {
  id: string;
  receivedAt: Date;
  subject: string;
  text: string;
  html: string;
}

export interface Inbox {
  /** Messages to exactly `address` received at or after `since`, newest first. */
  messagesTo(address: string, since: Date): Promise<InboxMessage[]>;
  remove(ids: string[]): Promise<void>;
}

/** Mailpit's HTTP API (v1): search by recipient, read one message, delete. */
export class MailpitInbox implements Inbox {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await this.fetchImpl(this.baseUrl.replace(/\/+$/, '') + path, { ...init, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`the Proov inbox answered HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  async messagesTo(address: string, since: Date): Promise<InboxMessage[]> {
    type Summary = { ID: string; Created: string; To?: { Address?: string }[] };
    const found = await this.json<{ messages?: Summary[] }>(`/api/v1/search?limit=20&query=${encodeURIComponent(`to:"${address}"`)}`);
    const out: InboxMessage[] = [];
    for (const m of found.messages ?? []) {
      const receivedAt = new Date(m.Created);
      // Search matches loosely; only messages to exactly this address, after `since`, count.
      if (receivedAt < since || !(m.To ?? []).some((t) => t.Address?.toLowerCase() === address.toLowerCase())) continue;
      const full = await this.json<{ Subject?: string; Text?: string; HTML?: string }>(`/api/v1/message/${encodeURIComponent(m.ID)}`);
      out.push({ id: m.ID, receivedAt, subject: full.Subject ?? '', text: full.Text ?? '', html: full.HTML ?? '' });
    }
    return out.sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime());
  }

  async remove(ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.json('/api/v1/messages', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ IDs: ids }) });
  }
}

/** An inbox kept in memory (tests, and sites under test that run in the same process). */
export class MemoryInbox implements Inbox {
  private readonly messages: (InboxMessage & { to: string })[] = [];
  private seq = 0;

  deliver(to: string, mail: { subject: string; text?: string; html?: string }): void {
    this.messages.push({ id: `m${++this.seq}`, to: to.toLowerCase(), receivedAt: new Date(), subject: mail.subject, text: mail.text ?? '', html: mail.html ?? '' });
  }

  get size(): number {
    return this.messages.length;
  }

  async messagesTo(address: string, since: Date): Promise<InboxMessage[]> {
    return this.messages
      .filter((m) => m.to === address.toLowerCase() && m.receivedAt >= since)
      .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())
      .map(({ to: _to, ...m }) => m);
  }

  async remove(ids: string[]): Promise<void> {
    for (const id of ids) {
      const i = this.messages.findIndex((m) => m.id === id);
      if (i >= 0) this.messages.splice(i, 1);
    }
  }
}

export interface SignInMail {
  subject: string;
  /** A one-time code from the email (digits only). */
  code?: string;
  /** A sign-in link on the site itself. */
  link?: string;
}

const CODE_WORDS = /code|otp|passcode|\bpin\b|verification|verify|one.?time|security|sign.?in|log.?in|رمز|كود|التحقق/i;
const LINK_WORDS = /log-?in|sign-?in|signin|magic|verify|confirm|auth|token|session|callback|activate|access/i;
const SKIP_LINK = /unsubscribe|privacy|terms|help|support|preferences|\.(png|jpe?g|gif|svg|webp|css|js)(\?|$)/i;

const decodeEntities = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');

function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  );
}

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, '');

/** The best sign-in link in the email: on the site (or a subdomain), looking like a login link. */
function signInLink(m: InboxMessage, siteUrl: string): string | undefined {
  let site: string;
  try {
    site = bareHost(new URL(siteUrl).hostname);
  } catch {
    return undefined;
  }
  const raw = [...m.html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((x) => decodeEntities(x[1]!));
  raw.push(...(m.text.match(/https?:\/\/[^\s<>"')\]]+/g) ?? []));
  let best: { url: string; score: number } | undefined;
  for (const href of raw) {
    let u: URL;
    try {
      u = new URL(href.trim());
    } catch {
      continue;
    }
    const host = bareHost(u.hostname);
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || (host !== site && !host.endsWith(`.${site}`)) || SKIP_LINK.test(u.pathname + u.search)) continue;
    const score = (LINK_WORDS.test(u.pathname + u.search) ? 3 : 0) + (/[A-Za-z0-9_-]{16,}/.test(u.pathname + u.search) ? 2 : 0);
    if (score >= 2 && (!best || score > best.score)) best = { url: u.toString(), score };
  }
  return best?.url;
}

/** The most likely one-time code: 4–8 digits near words like "code", a year never counts. */
function oneTimeCode(m: InboxMessage): string | undefined {
  const lines = `${m.subject}\n${m.text || htmlToText(m.html)}`.split(/\r?\n/);
  let best: { code: string; score: number } | undefined;
  lines.forEach((line, i) => {
    const near = CODE_WORDS.test(line) || CODE_WORDS.test(lines[i - 1] ?? '');
    const found: string[] = [];
    // Not part of a longer number, a decimal, a date or a phone number — a sentence's full stop is fine.
    for (const x of line.matchAll(/(?<![\d+]|\d[./:-])(\d{4,8})(?!\d|[./:-]\d)/g)) found.push(x[1]!);
    // "482 913" / "482-913", written in two halves for reading
    if (near) for (const x of line.matchAll(/(?<![\d+])(\d{3})[ -](\d{3})(?![\d])/g)) found.push(x[1]! + x[2]!);
    for (const code of found) {
      let score = (near ? 3 : 0) + (code.length === 6 ? 1 : 0);
      if (code.length === 4 && /^(19|20)\d\d$/.test(code)) score -= 5;
      if (score >= 1 && (!best || score > best.score)) best = { code, score };
    }
  });
  return best?.code;
}

export function readSignInMail(m: InboxMessage, siteUrl: string): SignInMail {
  const code = oneTimeCode(m);
  const link = signInLink(m, siteUrl);
  return { subject: m.subject, ...(code ? { code } : {}), ...(link ? { link } : {}) };
}

/** Where the login executor gets a test account's sign-in emails from. */
export interface MailSource {
  address: string;
  /** The first sign-in email received after `sinceMs` (polled), or null after `timeoutMs`. */
  next(sinceMs: number, timeoutMs: number): Promise<SignInMail | null>;
}

export function mailSource(inbox: Inbox, address: string, siteUrl: string, pollMs = 1500): MailSource {
  return {
    address,
    async next(sinceMs, timeoutMs) {
      const stop = Date.now() + timeoutMs;
      for (;;) {
        for (const m of await inbox.messagesTo(address, new Date(sinceMs))) {
          const mail = readSignInMail(m, siteUrl);
          if (mail.code || mail.link) {
            await inbox.remove([m.id]).catch((e: unknown) => console.warn(`[inbox] could not delete a used sign-in email: ${(e as Error).message}`));
            return mail;
          }
        }
        if (Date.now() + pollMs > stop) return null;
        await new Promise((r) => setTimeout(r, pollMs));
      }
    },
  };
}

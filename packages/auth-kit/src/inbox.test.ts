import { describe, expect, it } from 'vitest';
import { mailSource, MailpitInbox, MemoryInbox, readSignInMail, type InboxMessage } from './inbox.js';

const msg = (m: Partial<InboxMessage>): InboxMessage => ({ id: 'm1', receivedAt: new Date(), subject: '', text: '', html: '', ...m });
const site = 'https://shop.test/login';

describe('readSignInMail', () => {
  it('finds the code next to the word "code", not order numbers or years', () => {
    const m = msg({ subject: 'Order #10234 and your sign-in', text: 'Thanks for shopping since 2019.\nYour verification code is 482913\nOrder 10234 ships soon.' });
    expect(readSignInMail(m, site).code).toBe('482913');
  });

  it('reads a code from HTML and a code written in two halves', () => {
    expect(readSignInMail(msg({ html: '<p>Use this code to log in:</p><h2 style="letter-spacing:4px">771 204</h2>' }), site).code).toBe('771204');
    expect(readSignInMail(msg({ html: '<table><tr><td>Your one-time code</td></tr><tr><td><b>5521</b></td></tr></table>' }), site).code).toBe('5521');
  });

  it('reads a code at the end of a sentence, but not a decimal or a date', () => {
    expect(readSignInMail(msg({ text: 'Your Shop sign-in code is 482913. It expires in 10 minutes.' }), site).code).toBe('482913');
    expect(readSignInMail(msg({ text: 'Your code: 1234.56 is not a code; neither is 2026-10-29.' }), site).code).toBeUndefined();
  });

  it('a lone year or phone number is never a code', () => {
    expect(readSignInMail(msg({ text: 'Copyright 2026. Call +962 6 555 1234.' }), site).code).toBeUndefined();
  });

  it('picks the sign-in link on the site and ignores other sites, images and unsubscribe links', () => {
    const m = msg({
      html: `<img src="https://shop.test/logo.png"><a href="https://evil.test/login?token=abcdefghijklmnopqrstuv">x</a>
        <a href="https://shop.test/account/login/magic?token=Zx81kQ_93jdKs0aP2mNq&amp;next=%2Faccount">Sign in to Shop</a>
        <a href="https://shop.test/unsubscribe?u=abcdefghijklmnopqrstu">Unsubscribe</a><a href="https://shop.test/">Shop</a>`,
    });
    expect(readSignInMail(m, site).link).toBe('https://shop.test/account/login/magic?token=Zx81kQ_93jdKs0aP2mNq&next=%2Faccount');
  });

  it('accepts links on a subdomain of the site, from plain-text emails too', () => {
    const m = msg({ text: 'Open https://auth.shop.test/verify/6f1c2a9e4b7d8c0e1f2a3b4c to sign in.' });
    expect(readSignInMail(m, site).link).toBe('https://auth.shop.test/verify/6f1c2a9e4b7d8c0e1f2a3b4c');
  });
});

describe('mailSource', () => {
  it('waits for a new sign-in email, returns it once and deletes it', async () => {
    const inbox = new MemoryInbox();
    inbox.deliver('qa@inbox.test', { subject: 'Old', text: 'Your code is 111111' });
    const since = Date.now() + 5; // the old email arrived before we asked
    const source = mailSource(inbox, 'qa@inbox.test', site, 20);
    setTimeout(() => inbox.deliver('QA@inbox.test', { subject: 'Your code', text: 'Your code is 654321' }), 60);
    await new Promise((r) => setTimeout(r, 10));
    expect(await source.next(since, 2000)).toMatchObject({ code: '654321' });
    expect(inbox.size).toBe(1); // only the old one is left
    expect(await source.next(since, 100)).toBeNull();
  });

  it('ignores emails to other addresses', async () => {
    const inbox = new MemoryInbox();
    inbox.deliver('someone-else@inbox.test', { subject: 'Code', text: 'Your code is 222222' });
    expect(await mailSource(inbox, 'qa@inbox.test', site, 20).next(0, 100)).toBeNull();
  });
});

describe('MailpitInbox', () => {
  it('searches by recipient, keeps exact matches after the time given, and deletes', async () => {
    const calls: string[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url.replace('http://mailpit:8025', '')}${init?.body ? ` ${String(init.body)}` : ''}`);
      const body = url.includes('/search')
        ? {
            messages: [
              { ID: 'a', Created: '2026-10-29T10:00:05Z', To: [{ Address: 'qa@inbox.test' }] },
              { ID: 'b', Created: '2026-10-29T09:00:00Z', To: [{ Address: 'qa@inbox.test' }] },
              { ID: 'c', Created: '2026-10-29T10:00:06Z', To: [{ Address: 'qa+other@inbox.test' }] },
            ],
          }
        : url.includes('/message/a')
          ? { Subject: 'Code', Text: 'Your code is 123456', HTML: '' }
          : {};
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    const inbox = new MailpitInbox('http://mailpit:8025/', fake);
    const found = await inbox.messagesTo('qa@inbox.test', new Date('2026-10-29T10:00:00Z'));
    expect(found.map((m) => m.id)).toEqual(['a']);
    expect(calls[0]).toBe('GET /api/v1/search?limit=20&query=to%3A%22qa%40inbox.test%22');
    await inbox.remove(['a']);
    expect(calls.at(-1)).toBe('DELETE /api/v1/messages {"IDs":["a"]}');
  });
});

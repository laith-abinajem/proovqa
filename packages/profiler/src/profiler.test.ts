import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isPasswordWall, metaContents, profileSite } from './index.js';

describe('profileSite', () => {
  it('profiles the bug zoo as a small Arabic page (P1)', () => {
    const html = readFileSync(fileURLToPath(new URL('../../../bugzoo/p1-small/index.html', import.meta.url)), 'utf8');
    const p = profileSite(html, ['file:///index.html']);
    expect(p.primary).toBe('P1');
    expect(p.primaryLocale).toBe('ar');
    expect(p.rtl).toBe(true);
  });

  it('detects a Shopify store as e-commerce (P3)', () => {
    const html = '<html lang="en"><script src="https://cdn.shopify.com/s/x.js"></script><a href="/cart">Cart</a></html>';
    const p = profileSite(html);
    expect(p.platform).toBe('Shopify');
    expect(p.profiles).toContain('P3');
  });

  it('detects a Salla store and payment providers', () => {
    const html = '<html lang="ar" dir="rtl"><script src="https://cdn.salla.network/x.js"></script><script src="https://checkout.tabby.ai/x"></script><a href="/checkout">الدفع</a></html>';
    const p = profileSite(html);
    expect(p.platform).toBe('Salla');
    expect(p.signals.paymentProviders).toContain('Tabby');
  });

  it('detects a SaaS app with login + signup (P4)', () => {
    const html = '<html><a href="/login">Log in</a><a href="/signup">Sign up</a><script id="__NEXT_DATA__"></script></html>';
    const p = profileSite(html);
    expect(p.profiles).toContain('P4');
    expect(p.frameworks).toContain('Next.js');
  });

  it('marks a large site as a content site (P2)', () => {
    const urls = Array.from({ length: 40 }, (_, i) => `https://x.com/blog/post-${i}`);
    expect(profileSite('<html lang="en"></html>', urls).profiles).toContain('P2');
  });
});

describe('a page that only asks for a password', () => {
  const page = (body: string) => `<!doctype html><html><body>${body}</body></html>`;
  it('is a lock on the whole site, with or without a form around the box', () => {
    expect(isPasswordWall(page('<h1>Opening soon</h1><form method="post" action="/password"><input type="hidden" name="t" value="1"><label>Password <input type="password" name="password"></label><button>Enter</button></form><a href="/admin">Owner? Log in</a>'))).toBe(true);
    expect(isPasswordWall(page('<p>This site is private.</p><input type="password" id="pw"><button>Unlock</button>'))).toBe(true);
    expect(isPasswordWall(page('<form><input type="email" name="notify"><button>Notify me</button></form><form><input type="password" name="password"><button>Enter</button></form>'))).toBe(true);
  });
  it('is not a login, a new-password page, or a site with its menus', () => {
    expect(isPasswordWall(page('<form><input type="email" name="email"><input type="password" name="password"><button>Log in</button></form>'))).toBe(false);
    expect(isPasswordWall(page('<form><input type="password" name="new"><input type="password" name="confirm"><button>Save</button></form>'))).toBe(false);
    const menu = Array.from({ length: 9 }, (_, i) => `<a href="/p${i}">Page ${i}</a>`).join('');
    expect(isPasswordWall(page(`<nav>${menu}</nav><form><input type="password" name="post_password"><button>Enter</button></form>`))).toBe(false);
    expect(isPasswordWall(page('<h1>Welcome</h1><p>No form here.</p>'))).toBe(false);
  });
});

describe('a meta tag in the page head', () => {
  it('is read from real elements only, never from a comment, a script or another attribute', () => {
    const head = (inside: string) => `<!doctype html><html><head>${inside}</head><body></body></html>`;
    expect(metaContents(head('<meta name="proov-verification" content="TOKEN">'), 'proov-verification')).toEqual(['TOKEN']);
    expect(metaContents(head('<!-- <meta name="proov-verification" content="TOKEN"> -->'), 'proov-verification')).toEqual([]);
    expect(metaContents(head('<script>var s = \'<meta name="proov-verification" content="TOKEN">\';</script>'), 'proov-verification')).toEqual([]);
    expect(metaContents(head('<meta name="description" content="name=\'proov-verification\' content=\'TOKEN\'">'), 'proov-verification')).toEqual([]);
    expect(metaContents('<html><body><meta name="proov-verification" content="TOKEN"></body></html>', 'proov-verification')).toEqual([]);
  });
});


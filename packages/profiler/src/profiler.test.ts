import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { profileSite } from './index.js';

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

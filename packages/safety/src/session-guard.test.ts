import { describe, expect, it } from 'vitest';
import { guardAction } from './action-guard.js';
import { endsSession, loggedInUrlRisk } from './session-guard.js';

describe('loggedInUrlRisk', () => {
  it('finds links that end the session', () => {
    for (const u of [
      'https://shop.test/logout',
      'https://shop.test/account/log-out',
      'https://shop.test/users/sign_out',
      'https://shop.test/wp-login.php?action=logout&_wpnonce=1',
      'https://shop.test/auth/signoff',
      'https://shop.test/session/end-session',
    ]) {
      expect(loggedInUrlRisk(u), u).toBe('ends-session');
    }
  });

  it('finds plain links that change data', () => {
    expect(loggedInUrlRisk('https://shop.test/orders/42/cancel')).toBe('changes-data');
    expect(loggedInUrlRisk('https://shop.test/items/7/delete')).toBe('changes-data');
    expect(loggedInUrlRisk('https://shop.test/newsletter?unsubscribe=1')).toBe('changes-data');
    expect(loggedInUrlRisk('https://shop.test/cart?remove=12')).toBe('changes-data');
  });

  it('leaves ordinary pages alone, including words that only contain a risky word', () => {
    for (const u of [
      'https://shop.test/account',
      'https://shop.test/orders/42',
      'https://shop.test/products/stain-remover',
      'https://shop.test/cancellation-policy',
      'https://shop.test/blog/how-we-deleted-our-backlog',
      'https://shop.test/logo',
    ]) {
      expect(loggedInUrlRisk(u), u).toBeNull();
    }
  });
});

describe('endsSession', () => {
  it('matches log-out controls in English and Arabic', () => {
    expect(endsSession('Log out')).toBe(true);
    expect(endsSession('Sign out of all devices')).toBe(true);
    expect(endsSession('Logout')).toBe(true);
    expect(endsSession('تسجيل الخروج')).toBe(true);
    expect(endsSession('خروج')).toBe(true);
    expect(endsSession('Log in')).toBe(false);
    expect(endsSession('Checkout')).toBe(false);
  });

  it('the action guard never clicks a log-out control', () => {
    const d = guardAction({ verb: 'click', targetLabel: 'Sign out' }, { envType: 'test', permittedForms: [], denylist: [] });
    expect(d).toEqual({ allow: false, reason: 'ends-session' });
  });
});

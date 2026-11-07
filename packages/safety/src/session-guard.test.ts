import { describe, expect, it } from 'vitest';
import { guardAction } from './action-guard.js';
import { endsSession, loggedInUrlRisk, switchesAccount } from './session-guard.js';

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

describe('switching the account', () => {
  it('a link that switches to another workspace or user is not followed; a product named "switch" is', () => {
    for (const u of ['https://app.test/switch?org=2', 'https://app.test/workspaces/acme/switch', 'https://app.test/account/switch', 'https://app.test/admin/users/4/impersonate', 'https://app.test/users/change_company?company_id=2', 'https://app.test/select_organization/2', 'https://app.test/switchOrg?id=2', 'https://shop.test/stores/switch?id=4', 'https://app.test/select-business/2'])
      expect(loggedInUrlRisk(u), u).toBe('switches-account');
    for (const u of ['https://shop.test/products/nintendo-switch', 'https://app.test/account/change-password', 'https://app.test/api/current-user', 'https://app.test/settings/change-company-name', 'https://app.test/account/set-account-currency', 'https://app.test/current-team'])
      expect(loggedInUrlRisk(u), u).toBeNull();
    expect(loggedInUrlRisk('https://app.test/current-team', 'PUT')).toBe('switches-account');
    expect(loggedInUrlRisk('https://app.test/items/deleteItem?id=4')).toBe('changes-data');
  });

  it('a control that takes the account to another workspace or user, by its label', () => {
    for (const l of ['Switch workspace', 'Switch to the Beta workspace', 'Leave organization', 'Change team', 'Select a company', 'Impersonate', 'Switch store', 'Select business', 'Leave accounts', 'تبديل الحساب', 'تغيير الفرع']) expect(switchesAccount(l), l).toBe(true);
    for (const l of ['Switch to dark mode', 'Change password', 'Account settings', 'Change account settings', 'Select users', 'Team members', 'تغيير كلمة المرور', 'تبديل اللغة']) expect(switchesAccount(l), l).toBe(false);
  });
});

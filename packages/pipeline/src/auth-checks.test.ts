import { describe, expect, it } from 'vitest';
import { authChanged } from './auth-checks.js';

describe('authChanged', () => {
  it('knows a change to sign-in by its files, by what uses the changed code, or by what it says', () => {
    for (const path of ['src/auth/verify.ts', 'api/login.go', 'lib/SessionStore.php', 'middleware/guard.py', 'app/jwt.rb', 'routes/sign-in.tsx']) {
      expect(authChanged({ files: [{ path }] }), path).toBe(true);
    }
    expect(authChanged({ files: [{ path: 'lib/time.ts' }], impact: [{ symbol: 'verifyToken', changedIn: 'lib/time.ts', usedIn: ['api/a.ts'] }] })).toBe(true);
    expect(authChanged({ summary: 'Users are signed out after an hour of no use' })).toBe(false);
    expect(authChanged({ summary: 'Fixes the session timeout' })).toBe(true);
    expect(authChanged({ title: 'Passwords must be 12 characters' })).toBe(true);
    expect(authChanged({ ticket: { key: '#1', title: 'Admin role cannot edit invoices', body: '' } })).toBe(true);
  });

  it('leaves other changes alone', () => {
    expect(authChanged({ files: [{ path: 'src/invoices/total.ts' }, { path: 'web/cart.tsx' }], summary: 'The cart shows free shipping' })).toBe(false);
    // A ticket body mentions everything; only its title says what the change is.
    expect(authChanged({ ticket: { key: '#2', title: 'Invoice totals', body: 'After login, open the invoice.' } })).toBe(false);
  });
});

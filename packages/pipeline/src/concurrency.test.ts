import { describe, expect, it } from 'vitest';
import { loginsTogether } from './concurrency.js';

describe('logging in several times at once', () => {
  it('all in and still in: nothing to say', () => {
    expect(loginsTogether({ shared: false, attempted: 5, ok: 5, still: 5 })).toEqual({ loginFails: false, singleSession: false });
  });

  it('some lost while one login alone works and keeps the first: logins fail when made together', () => {
    expect(loginsTogether({ shared: false, attempted: 5, ok: 3, still: 3, alone: { works: true, endsFirst: false } })).toEqual({ loginFails: true, singleSession: false });
  });

  it('a second login ends the first: one session per account, not failed logins', () => {
    expect(loginsTogether({ shared: false, attempted: 5, ok: 2, still: 1, alone: { works: true, endsFirst: true } })).toEqual({ loginFails: false, singleSession: true });
  });

  it('when the lone logins fail too, nothing is said about logging in together', () => {
    expect(loginsTogether({ shared: false, attempted: 5, ok: 2, still: 2, alone: { works: false, endsFirst: false } })).toEqual({ loginFails: false, singleSession: false });
  });

  it('one shared login: never failed logins; sessions it lost still show', () => {
    expect(loginsTogether({ shared: true, attempted: 5, ok: 5, still: 3 })).toEqual({ loginFails: false, singleSession: true });
  });
});

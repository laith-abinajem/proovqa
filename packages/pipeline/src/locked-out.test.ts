import { describe, expect, it } from 'vitest';
import { lockedOut } from './locked-out.js';

const WALL = '<html><body><form><input type="password" name="password"><button>Enter</button></form></body></html>';
const NONE = { bypassHeader: false, stagingPassword: false };
const SITE = '<html><body><h1>Welcome</h1><a href="/about">About</a></body></html>';

describe('a site Proov could not get into', () => {
  it('says why, and what the owner can do, when nothing could be tested', () => {
    expect(lockedOut({ status: 401 }, [], NONE)).toMatch(/username and password .*HTTP 401.*Save them under Sites → Access/);
    expect(lockedOut({ status: 401 }, [], { bypassHeader: false, stagingPassword: true })).toMatch(/did not accept the staging password/);
    expect(lockedOut({ status: 403 }, [], NONE)).toMatch(/refused Proov \(HTTP 403\).*save its bypass header/);
    expect(lockedOut({ status: 403 }, [], { bypassHeader: true, stagingPassword: false })).toMatch(/although the bypass header .* was sent/);
    expect(lockedOut({ status: 200 }, [{ html: WALL }], NONE)).toMatch(/only a page asking for a password/);
    // No answer at all is no look at the site (found on a real site behind a bot wall): no verdict on it.
    expect(lockedOut({ status: 0 }, [], NONE)).toMatch(/did not answer in time.*Scan again/);
  });

  it('is not said when anything was tested, or when the site is simply broken', () => {
    expect(lockedOut({ status: 200 }, [{ html: WALL }, { html: SITE }], NONE)).toBeNull();
    expect(lockedOut({ status: 403 }, [{ html: SITE }], NONE)).toBeNull();
    expect(lockedOut({ status: 404 }, [], NONE)).toBeNull();
    expect(lockedOut({ status: 500 }, [], NONE)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { parseSession } from './session-import.js';

const site = 'https://app.shop.test/dashboard';
const future = Math.floor(Date.now() / 1000) + 86_400 * 10;

describe('parseSession', () => {
  it('reads a Cookie-Editor export and keeps only the site’s cookies', () => {
    const exported = JSON.stringify([
      { name: 'session', value: 'abc', domain: '.shop.test', path: '/', expirationDate: future, secure: true, httpOnly: true, sameSite: 'lax' },
      { name: 'csrftoken', value: 'xyz', domain: 'app.shop.test', path: '/', secure: true, sameSite: 'no_restriction' },
      { name: 'SID', value: 'google', domain: '.google.com', path: '/', expirationDate: future },
    ]);
    const r = parseSession(exported, site);
    if ('error' in r) throw new Error(r.error);
    expect(r.state.cookies.map((c) => c.name)).toEqual(['session', 'csrftoken']);
    expect(r.state.cookies[1]!.sameSite).toBe('None');
    expect(r.expiresAt?.getTime()).toBe(future * 1000);
  });

  it('reads a Cookie header copied from the developer tools', () => {
    const r = parseSession('Cookie: session=abc; theme=dark', site);
    if ('error' in r) throw new Error(r.error);
    expect(r.state.cookies.map((c) => `${c.name}=${c.value}@${c.domain}`)).toEqual(['session=abc@app.shop.test', 'theme=dark@app.shop.test']);
    expect(r.expiresAt).toBeNull();
  });

  it('reads a Playwright storage state, with local storage of the site only', () => {
    const state = {
      cookies: [{ name: 'sid', value: '1', domain: 'app.shop.test', path: '/', expires: -1, httpOnly: true, secure: true, sameSite: 'Lax' }],
      origins: [
        { origin: 'https://app.shop.test', localStorage: [{ name: 'token', value: 't' }] },
        { origin: 'https://other.test', localStorage: [{ name: 'x', value: 'y' }] },
      ],
    };
    const r = parseSession(JSON.stringify(state), site);
    if ('error' in r) throw new Error(r.error);
    expect(r.state.origins.map((o) => o.origin)).toEqual(['https://app.shop.test']);
  });

  it('explains what is wrong', () => {
    expect(parseSession('', site)).toMatchObject({ error: expect.stringContaining('paste') });
    expect(parseSession('[{"name":"SID","value":"g","domain":".google.com"}]', site)).toMatchObject({ error: expect.stringContaining('no cookies for app.shop.test') });
    expect(parseSession('[{"name":"s","value":"1","domain":"shop.test","expirationDate":1000}]', site)).toMatchObject({ error: expect.stringContaining('expired') });
    expect(parseSession('{not json', site)).toMatchObject({ error: expect.stringContaining('JSON') });
  });
});

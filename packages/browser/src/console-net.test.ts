import { describe, expect, it } from 'vitest';
import { captureToCandidates, isExpectedFailure, resourceKey } from './console-net.js';
import { sourceOf, type ScriptError } from './script-errors.js';
import type { PageCapture } from './session.js';

const capture = (failed: { url: string; status: number }[]): PageCapture => ({
  consoleErrors: [],
  scriptErrors: { all: [] },
  failedRequests: failed,
  requests: [],
  mainStatus: 200,
  mainHeaders: {},
  network: [],
  console: [],
  api: [],
});

describe('network findings', () => {
  it('ignores bot-check probes that fail by design (Cloudflare Turnstile PAT 401)', () => {
    const url = 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/pat/a51d63b37f4d2891/1793226673668/e76c69762b43ccf9c57e826740d3d4cf/x';
    expect(isExpectedFailure(url)).toBe(true);
    expect(captureToCandidates(capture([{ url, status: 401 }]), 'https://shop.example.com/')).toEqual([]);
  });

  it('a visitor\'s page asking its own API whether it is signed in is not a bug; the same 401 to a signed-in page is', () => {
    const url = 'https://shop.example.com/api/me';
    const asked: PageCapture = { ...capture([{ url, status: 401 }]), requests: [{ url, method: 'GET', resourceType: 'fetch' }] };
    expect(captureToCandidates(asked, 'https://shop.example.com/')).toEqual([]);
    expect(captureToCandidates(asked, 'https://shop.example.com/', true)).toHaveLength(1);
    const loaded: PageCapture = { ...capture([{ url, status: 401 }]), requests: [{ url, method: 'GET', resourceType: 'script' }] };
    expect(captureToCandidates(loaded, 'https://shop.example.com/')).toHaveLength(1);
    const elsewhere = 'https://other.example.net/api/me';
    expect(captureToCandidates({ ...capture([{ url: elsewhere, status: 401 }]), requests: [{ url: elsewhere, method: 'GET', resourceType: 'fetch' }] }, 'https://shop.example.com/')).toHaveLength(1);
  });

  it('reports one finding for the same resource requested with different one-time tokens', () => {
    const a = 'https://cdn.example.net/assets/a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/app.js?v=1';
    const b = 'https://cdn.example.net/assets/f9e8d7c6b5a4f9e8d7c6b5a4f9e8d7c6/app.js?v=2';
    expect(resourceKey(a)).toBe(resourceKey(b));
    const c = captureToCandidates(capture([{ url: a, status: 404 }, { url: b, status: 404 }]), 'https://shop.example.com/');
    expect(c).toHaveLength(1);
    expect(c[0]!.locator).toBe('https://cdn.example.net/assets/:token/app.js');
  });

  it('still reports a real broken first-party script', () => {
    const c = captureToCandidates(capture([{ url: 'https://shop.example.com/js/app.js', status: 404 }]), 'https://shop.example.com/');
    expect(c[0]).toMatchObject({ ruleId: 'net-4xx', category: 'functional', severity: 'S3' });
  });
});

describe('whose a script error is', () => {
  const page = 'https://www.shop.example.com/products/4';
  const thrown = (message: string, ...at: string[]): ScriptError => ({ message, stack: [`TypeError: ${message}`, ...at.map((a) => `    at ${a}`)].join('\n') });
  const theme = thrown("Cannot read properties of undefined (reading 'msie')", 'https://www.shop.example.com/wp-content/themes/Savia/js/jquery.jqzoom-core.js?ver=6.7.11:23:28');
  const ad = thrown('Uncaught (in promise) undefined', 'f.onerror (https://pagead2.googlesyndication.com/pagead/managed/js/adsense/show_ads_impl_fy2021.js:100:412)');
  const sandboxed = thrown("Failed to read the 'serviceWorker' property from 'Navigator': Service worker is disabled because the context is sandboxed", '<anonymous>:3:15', '<anonymous>:5:7');
  const ownApi = { message: `Unexpected token 'I', "Internal S"... is not valid JSON`, stack: '' };

  it("the site's when its own script is anywhere on the stack, even under another host's library", () => {
    expect(sourceOf(theme, page, {})).toEqual({ by: 'site' });
    const viaCdn = thrown('Syntax error, unrecognized expression: a[href="https://www.shop.example.com/?s=O\'Brien "Co""]', 'Function.error (https://code.jquery.com/jquery-3.7.1.min.js:2:1)', 'search (https://cdn.shop.example.com/app.js:9:9)');
    expect(sourceOf(viaCdn, page, {})).toEqual({ by: 'site' });
  });

  it("another party's when every script on the stack is another host's; an address in the message itself does not count", () => {
    expect(sourceOf(ad, page, {})).toEqual({ by: 'third-party', from: 'pagead2.googlesyndication.com' });
    expect(sourceOf(thrown('a[href="https://www.shop.example.com/x"]', 'https://jetpack.wordpress.com/__challenge/challenge.js:1:4856'), page, {})).toEqual({ by: 'third-party', from: 'jetpack.wordpress.com' });
  });

  it('naming no script, the frame that threw decides; an engine that cannot say leaves it to the site', () => {
    expect(sourceOf(ownApi, page, { ownDocument: new Set([ownApi.message]) })).toEqual({ by: 'site' });
    expect(sourceOf(sandboxed, page, { ownDocument: new Set([ownApi.message]) })).toEqual({ by: 'third-party', from: 'an embedded frame' });
    expect(sourceOf(sandboxed, page, {})).toEqual({ by: 'site' });
  });

  it("reports another party's error as theirs, an observation, and the site's own as a bug", () => {
    const c = captureToCandidates({ ...capture([]), scriptErrors: { all: [theme, ad, sandboxed], ownDocument: new Set() } }, page);
    expect(c.map((x) => [x.ruleId, x.title, x.observation ?? false, x.owner ?? 'site'])).toEqual([
      ['js-uncaught-error', `Uncaught JavaScript error: ${theme.message}`, false, 'site'],
      ['js-third-party-error', 'Third-party script error (pagead2.googlesyndication.com): Uncaught (in promise) undefined', true, 'third-party'],
      ['js-third-party-error', `Third-party script error (an embedded frame): ${sandboxed.message.slice(0, 120)}`, true, 'third-party'],
    ]);
  });

  it("a failed request to another host is theirs too; a look-alike host is not the site", () => {
    const c = captureToCandidates(capture([{ url: 'https://widgets.example.net/chat.js', status: 404 }, { url: 'https://evilshop.example.com/x.js', status: 404 }]), 'https://shop.example.com/');
    expect(c.map((x) => [x.title.split(':')[0], x.observation ?? false, x.owner ?? 'site'])).toEqual([
      ['Third-party resource failed (404)', true, 'third-party'],
      ['Third-party resource failed (404)', true, 'third-party'],
    ]);
  });
});

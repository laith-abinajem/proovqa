// Gatekeeper — first contact with any target before a scan touches it.
// 1. strict URL validation (http/https only, no credentials in URL)
// 2. DNS resolve + block private/reserved IPs (SSRF / pointing at internal networks)
// 3. one GET to check reachability, final URL after redirects, bot walls / CAPTCHA
// Returns only a small verdict + facts. Local files (bug zoo) bypass the network checks.

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isPrivateOrReservedHost, readCappedText } from '@proov/safety';

export type GateVerdict = 'safe' | 'unsafe' | 'blocked';

export interface GateResult {
  verdict: GateVerdict;
  reason?: string;
  kind: 'url' | 'file';
  finalUrl?: string;
  status?: number;
  https?: boolean;
  botWall?: boolean;
  captcha?: boolean;
}

const BOT_WALL = /cf-chl|challenge-platform|just a moment|attention required|access denied|captcha|hcaptcha|recaptcha|turnstile|perimeterx|px-captcha|datadome/i;

export function validateTargetUrl(raw: string): { ok: true; url: URL } | { ok: false; reason: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'not-a-valid-url' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'only-http-https-allowed' };
  if (url.username || url.password) return { ok: false, reason: 'credentials-in-url-not-allowed' };
  if (!url.hostname || url.hostname.length > 253) return { ok: false, reason: 'bad-hostname' };
  if (isPrivateOrReservedHost(url.hostname)) return { ok: false, reason: 'private-or-reserved-host' };
  return { ok: true, url };
}

export interface GateOptions {
  /** Allow localhost / private targets — only for local development of your own site. */
  allowPrivate?: boolean;
  fetchImpl?: typeof fetch;
  userAgent?: string;
}

export async function gatekeeperCheck(target: string, opts: GateOptions = {}): Promise<GateResult> {
  // Local file (bug zoo / local HTML) — no network involved.
  if (!/^https?:\/\//i.test(target)) return { verdict: 'safe', kind: 'file' };

  const v = validateTargetUrl(target);
  if (!v.ok) {
    if (!(opts.allowPrivate && v.reason === 'private-or-reserved-host')) {
      return { verdict: 'unsafe', kind: 'url', reason: v.reason };
    }
  }
  const url = new URL(target);

  // DNS → every resolved address must be public (unless private is explicitly allowed).
  if (!opts.allowPrivate && !isIP(url.hostname)) {
    try {
      const addrs = await lookup(url.hostname, { all: true });
      if (addrs.some((a) => isPrivateOrReservedHost(a.address))) {
        return { verdict: 'unsafe', kind: 'url', reason: 'resolves-to-private-address' };
      }
    } catch {
      return { verdict: 'blocked', kind: 'url', reason: 'dns-lookup-failed' };
    }
  }

  const f = opts.fetchImpl ?? fetch;
  try {
    const res = await f(url.toString(), {
      redirect: 'follow',
      headers: { 'user-agent': opts.userAgent ?? 'ProovBot/0.1 (+https://proovqa.com/bot)' },
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await readCappedText(res, 200_000)).text;
    const finalUrl = res.url || url.toString();
    const finalHost = new URL(finalUrl).hostname;
    if (!opts.allowPrivate && isPrivateOrReservedHost(finalHost)) {
      return { verdict: 'unsafe', kind: 'url', reason: 'redirects-to-private-host' };
    }
    const captcha = /captcha|turnstile|hcaptcha|recaptcha/i.test(body) && body.length < 50_000;
    const botWall = (res.status === 403 || res.status === 429 || res.status === 503) && BOT_WALL.test(body);
    if (botWall) {
      return { verdict: 'blocked', kind: 'url', reason: 'bot-protection', finalUrl, status: res.status, botWall, captcha };
    }
    if (res.status >= 500) {
      return { verdict: 'blocked', kind: 'url', reason: `server-error-${res.status}`, finalUrl, status: res.status };
    }
    return {
      verdict: 'safe',
      kind: 'url',
      finalUrl,
      status: res.status,
      https: finalUrl.startsWith('https://'),
      botWall: false,
      captcha,
    };
  } catch (e) {
    return { verdict: 'blocked', kind: 'url', reason: `unreachable: ${(e as Error).message}` };
  }
}

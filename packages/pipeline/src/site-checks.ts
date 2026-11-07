// Site-level checks that need the network (run once per scan, on the start URL):
// TLS certificate, http->https redirect, soft-404, robots/sitemap, favicon, broken links.

import { isPrivateOrReservedHost, publicLookup } from '@proov/safety';
import { connect } from 'node:tls';
import type { CrawlResult } from '@proov/crawler';
import type { DetectorCandidate } from '@proov/detectors';

export interface SiteFacts {
  https: boolean;
  ssl: { valid: boolean; daysLeft: number | null; error?: string } | null;
  httpRedirectsToHttps: boolean | null;
  soft404: boolean | null;
  robotsFound: boolean;
  robotsDisallowAll: boolean;
  sitemapFound: boolean;
  favicon: boolean | null;
  /** AI crawlers robots.txt shuts out entirely, and whether the site publishes /llms.txt. */
  aiCrawlersBlocked: string[];
  llmsTxt: boolean;
}

/** Well-known AI crawlers, by the token each vendor documents (robots.txt is case-insensitive). */
export const AI_CRAWLERS: Record<string, string> = {
  gptbot: 'GPTBot (OpenAI)',
  'oai-searchbot': 'OAI-SearchBot (OpenAI)',
  'chatgpt-user': 'ChatGPT-User (OpenAI)',
  claudebot: 'ClaudeBot (Anthropic)',
  perplexitybot: 'PerplexityBot (Perplexity)',
  'google-extended': 'Google-Extended (Google)',
  'applebot-extended': 'Applebot-Extended (Apple)',
  ccbot: 'CCBot (Common Crawl)',
};

/** The certificate the site's own address shows. Outside local development the connection goes only to an address its
 *  name was checked to resolve to, and is dropped unread if it reached a private one. */
export function certInfo(host: string, allowPrivate: boolean): Promise<{ valid: boolean; daysLeft: number | null; error?: string }> {
  return new Promise((resolve) => {
    if (!allowPrivate && isPrivateOrReservedHost(host)) return resolve({ valid: false, daysLeft: null, error: `${host} is a private or reserved address` });
    const sock = connect({ host, port: 443, servername: host, timeout: 10_000, rejectUnauthorized: false, ...(allowPrivate ? {} : { lookup: publicLookup }) }, () => {
      if (!allowPrivate && isPrivateOrReservedHost(sock.remoteAddress ?? '')) {
        sock.destroy();
        return resolve({ valid: false, daysLeft: null, error: `${host} leads to a private or reserved address` });
      }
      const cert = sock.getPeerCertificate();
      const authorized = sock.authorized;
      const err = sock.authorizationError ? String(sock.authorizationError) : undefined;
      sock.end();
      if (!cert || !cert.valid_to) return resolve({ valid: false, daysLeft: null, error: err ?? 'no certificate' });
      const daysLeft = Math.floor((new Date(cert.valid_to).getTime() - Date.now()) / 86_400_000);
      resolve({ valid: authorized, daysLeft, ...(err ? { error: err } : {}) });
    });
    sock.on('error', (e) => resolve({ valid: false, daysLeft: null, error: e.message }));
    sock.on('timeout', () => {
      sock.destroy();
      resolve({ valid: false, daysLeft: null, error: 'timeout' });
    });
  });
}

async function status(url: string, ua: string, f: typeof fetch, redirect: RequestRedirect = 'follow'): Promise<{ status: number; location: string | null; url: string } | null> {
  try {
    const r = await f(url, { redirect, headers: { 'user-agent': ua }, signal: AbortSignal.timeout(15_000) });
    // Only the status matters: the body is never downloaded.
    await r.body?.cancel().catch((e: unknown) => console.warn(`[site-checks] could not stop reading ${url}: ${(e as Error).message}`));
    return { status: r.status, location: r.headers.get('location'), url: r.url };
  } catch {
    return null;
  }
}

export async function runSiteChecks(
  startUrl: string,
  crawl: CrawlResult,
  homeHtml: string,
  ua: string,
  /** Adds the site's access headers (bypass header, staging password) to the site's requests, and reaches only
   *  public addresses outside local development. */
  fetchImpl: typeof fetch,
  allowPrivate: boolean,
): Promise<{ facts: SiteFacts; candidates: DetectorCandidate[] }> {
  const u = new URL(startUrl);
  const out: DetectorCandidate[] = [];
  const add = (c: Omit<DetectorCandidate, 'detector' | 'deterministic'>) => out.push({ detector: 'site', deterministic: true, ...c });

  const https = u.protocol === 'https:';
  let ssl: SiteFacts['ssl'] = null;
  if (https) {
    ssl = await certInfo(u.hostname, allowPrivate);
    if (!ssl.valid && ssl.daysLeft !== null && ssl.daysLeft < 0) {
      add({ ruleId: 'golive-ssl-expired', category: 'security', severity: 'S1', oracle: 'standards', title: `TLS certificate expired ${-ssl.daysLeft} day(s) ago`, locator: u.hostname });
    } else if (!ssl.valid) {
      add({ ruleId: 'golive-ssl-invalid', category: 'security', severity: 'S1', oracle: 'standards', title: `TLS certificate is not valid (${ssl.error ?? 'unknown'})`, locator: u.hostname });
    } else if (ssl.daysLeft !== null && ssl.daysLeft < 21) {
      add({ ruleId: 'golive-ssl-expiring', category: 'security', severity: ssl.daysLeft < 7 ? 'S2' : 'S3', oracle: 'standards', title: `TLS certificate expires in ${ssl.daysLeft} day(s)`, locator: u.hostname });
    }
  } else if (!isPrivateOrReservedHost(u.hostname)) {
    // A local or private address is not where visitors arrive: its going live is not being judged.
    add({ ruleId: 'golive-not-https', category: 'security', severity: 'S2', oracle: 'standards', title: 'Site is served over plain http (no encryption)', locator: u.origin });
  }

  // http -> https redirect
  let httpRedirectsToHttps: boolean | null = null;
  if (https) {
    const r = await status(`http://${u.host}${u.pathname}`, ua, fetchImpl, 'manual');
    if (r) {
      httpRedirectsToHttps = r.status >= 300 && r.status < 400 && !!r.location && r.location.startsWith('https://');
      if (!httpRedirectsToHttps && r.status < 400) {
        add({ ruleId: 'golive-no-https-redirect', category: 'security', severity: 'S3', oracle: 'standards', title: 'http:// version of the site does not redirect to https://', locator: `http://${u.host}` });
      }
    }
  }

  // soft 404
  let soft404: boolean | null = null;
  const probe = await status(`${u.origin}/proov-404-check-${Math.random().toString(36).slice(2, 10)}`, ua, fetchImpl);
  if (probe) {
    soft404 = probe.status === 200;
    if (soft404) {
      add({ ruleId: 'golive-soft-404', category: 'seo', severity: 'S3', oracle: 'standards', title: 'Unknown URLs return 200 instead of 404 (soft 404)', locator: `${u.origin}/<random>` });
    }
  }

  // robots / sitemap
  if (crawl.robots.disallowAll) {
    add({ ruleId: 'golive-robots-disallow-all', category: 'seo', severity: 'S2', oracle: 'claims', title: 'robots.txt blocks the entire site from search engines (Disallow: /)', locator: `${u.origin}/robots.txt` });
  }
  const aiCrawlersBlocked = crawl.robots.disallowAll ? [] : crawl.robots.blockedAgents.filter((a) => AI_CRAWLERS[a]).map((a) => AI_CRAWLERS[a]!);
  if (aiCrawlersBlocked.length) {
    add({
      ruleId: 'seo-ai-crawlers-blocked',
      category: 'seo',
      severity: 'S4',
      oracle: 'users-desires',
      observation: true,
      title: 'robots.txt shuts AI crawlers out of the whole site',
      locator: `${u.origin}/robots.txt`,
      detail: `Blocked entirely: ${aiCrawlersBlocked.join(', ')}. AI assistants and AI search that rely on them cannot read — or cite — your pages. Fine if intended; otherwise remove these groups or narrow their Disallow rules.`,
    });
  }
  const llms = await status(`${u.origin}/llms.txt`, ua, fetchImpl);
  const llmsTxt = !!llms && llms.status === 200;
  const sitemapFound = crawl.sitemapUrls > 0;
  if (!sitemapFound) {
    add({ ruleId: 'golive-no-sitemap', category: 'seo', severity: 'S4', oracle: 'standards', title: 'No sitemap.xml found', locator: `${u.origin}/sitemap.xml` });
  }

  // favicon
  let favicon: boolean | null = /<link[^>]+rel=["'][^"']*icon[^"']*["']/i.test(homeHtml);
  if (!favicon) {
    const f = await status(`${u.origin}/favicon.ico`, ua, fetchImpl);
    favicon = !!f && f.status === 200;
  }
  if (!favicon) {
    add({ ruleId: 'golive-no-favicon', category: 'content', severity: 'S4', oracle: 'image', title: 'No favicon — browser tabs and bookmarks show a blank icon', locator: '<head>' });
  }

  // broken links (from the crawl)
  for (const b of crawl.brokenInternal) {
    add({
      ruleId: 'link-broken-internal',
      category: 'functional',
      severity: 'S3',
      oracle: 'purpose',
      title: `Broken internal link (${b.status}): ${b.url}`,
      locator: b.url,
      detail: b.foundOn.length ? `Linked from:\n${b.foundOn.join('\n')}` : 'Found in sitemap',
    });
  }
  for (const b of crawl.brokenExternal) {
    add({
      ruleId: 'link-broken-external',
      category: 'content',
      severity: 'S4',
      oracle: 'purpose',
      title: `Dead external link (${b.status}): ${b.url}`,
      locator: b.url,
      detail: `Linked from:\n${b.foundOn.join('\n')}`,
    });
  }

  return {
    facts: {
      https,
      ssl,
      httpRedirectsToHttps,
      soft404,
      robotsFound: crawl.robots.found,
      robotsDisallowAll: crawl.robots.disallowAll,
      sitemapFound,
      favicon,
      aiCrawlersBlocked,
      llmsTxt,
    },
    candidates: out,
  };
}

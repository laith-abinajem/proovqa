// The network guard for checks that act on a page (clicking controls, searching a list): on
// production every first-party write is blocked, so acting can never place an order, send a form
// or delete anything. It also counts the page's requests, the writes it blocked (the page may then
// show an error — Proov's doing, never reported) and the site's own HTTP 5xx answers.
// Allowed requests go on with fallback(), not continue(), so the context's own guards still see
// them (private addresses, and logout / data-changing links when logged in).

import type { Page, Route } from 'playwright';
import { guardRequest } from '@proov/safety';
import { safeRoute } from './safe-route.js';

export interface NetGuardOptions {
  envType: 'production' | 'test';
  /** Address parts of forms the customer allowed Proov to send. */
  permittedForms?: string[];
  /** Local development of your own site on localhost/private addresses. */
  allowPrivate?: boolean;
}

export interface NetWatch {
  /** Requests the page made. */
  count: number;
  /** Writes the guard stopped. */
  blocked: number;
  /** The site's own answers with HTTP 5xx (same host as the page). */
  failed: { url: string; status: number }[];
}

export const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Installs the guard on `page` (whose address is `url`); `remove` takes it off again. */
export async function guardNetwork(page: Page, url: string, opts: NetGuardOptions): Promise<{ net: NetWatch; remove: () => Promise<void> }> {
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  })();
  const net: NetWatch = { count: 0, blocked: 0, failed: [] };
  const permitted = opts.permittedForms ?? [];
  const block = (route: Route) => {
    net.blocked++;
    return route.abort('blockedbyclient');
  };
  const handler = safeRoute((route: Route) => {
    const req = route.request();
    net.count++;
    const u = req.url();
    if (!/^https?:/i.test(u)) return route.fallback();
    if (opts.allowPrivate) {
      // Local dev: only the write rule applies (private hosts are the point of the test).
      const isWrite = !SAFE_METHODS.has(req.method().toUpperCase());
      const ok = !isWrite || opts.envType === 'test' || permitted.some((p) => new URL(u).pathname.includes(p));
      return ok ? route.fallback() : block(route);
    }
    const d = guardRequest(
      { method: req.method(), url: u },
      { envType: opts.envType, allowedHosts: [host, new URL(u).hostname], permittedWritePatterns: permitted, safeWritePatterns: [] },
    );
    return d.allow ? route.fallback() : block(route);
  });
  // The site's own server failing: another site's outage is not this page's bug.
  const onResponse = (res: { status(): number; url(): string }) => {
    if (res.status() < 500) return;
    try {
      if (new URL(res.url()).hostname === host) net.failed.push({ url: res.url().split('?')[0]!, status: res.status() });
    } catch {
      // An address that does not parse is not the site's.
    }
  };
  page.on('response', onResponse);
  await page.route('**/*', handler);
  return {
    net,
    remove: async () => {
      page.off('response', onResponse);
      // A closed page took its routes with it.
      if (!page.isClosed()) await page.unroute('**/*', handler);
    },
  };
}

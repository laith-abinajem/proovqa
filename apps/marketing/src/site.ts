// Proov's public website: the home page and ProovBot's page, with robots.txt and a sitemap. Its links into the
// dashboard (sign in, sign up, the scan box) use the dashboard's configured address.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PLANS } from '@proov/core';
import { escapeHtml } from '@proov/report';
import { sendServedHeaders } from '@proov/safety';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';

export interface SiteOptions {
  /** The dashboard: where a visitor signs up and scans. */
  appUrl: string;
  /** This site's own public address. */
  siteUrl: string;
}

const HTML = 'text/html; charset=utf-8';

/** What the site serves from apps/marketing/site; the pages get their {{NAME}}s filled. */
const FILES: Record<string, { file: string; type: string }> = {
  '/': { file: 'index.html', type: HTML },
  '/bot': { file: 'bot.html', type: HTML },
  '/favicon.svg': { file: 'favicon.svg', type: 'image/svg+xml' },
  '/og.png': { file: 'og.png', type: 'image/png' },
};
const PAGES = Object.keys(FILES).filter((path) => FILES[path]!.type === HTML);

const read = (file: string) => readFileSync(new URL(`../site/${file}`, import.meta.url));
const trimTrailingSlash = (url: string) => new URL(url).href.replace(/\/+$/, '');

/** A page with its {{NAME}}s filled: the dashboard's and the site's addresses, and the Free plan as the code enforces it. */
export function fill(text: string, opts: SiteOptions): string {
  const free = PLANS.free;
  const values: Record<string, string> = {
    APP: trimTrailingSlash(opts.appUrl),
    SITE: trimTrailingSlash(opts.siteUrl),
    FREE_SCANS: String(free.scansPerMonth),
    FREE_PAGES: String(free.pagesPerScan),
    FREE_MONITORS: String(free.monitors),
  };
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (placeholder, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`the website has no value for ${placeholder}`);
    return escapeHtml(value);
  });
}

/** Answers with a body fixed at start: 304 when the browser already has it, as its ETag says. */
function fixed(type: string, body: string | Buffer) {
  const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;
  return async (req: FastifyRequest, reply: FastifyReply) => {
    reply.type(type).header('cache-control', 'no-cache').header('etag', etag);
    return req.headers['if-none-match'] === etag ? reply.code(304).send() : reply.send(body);
  };
}

export function buildSite(opts: SiteOptions): FastifyInstance {
  const app = Fastify({ logger: false });
  app.addHook('onSend', sendServedHeaders);
  for (const [path, { file, type }] of Object.entries(FILES)) {
    const bytes = read(file);
    app.get(path, fixed(type, type === HTML ? fill(bytes.toString('utf8'), opts) : bytes));
  }
  const site = trimTrailingSlash(opts.siteUrl);
  app.get('/robots.txt', fixed('text/plain; charset=utf-8', `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`));
  const urls = PAGES.map((path) => `  <url><loc>${escapeHtml(site + path)}</loc></url>`).join('\n');
  app.get('/sitemap.xml', fixed('application/xml; charset=utf-8', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`));
  const notFoundPage = fill(read('404.html').toString('utf8'), opts);
  app.setNotFoundHandler(async (_req, reply) => reply.code(404).type(HTML).send(notFoundPage));
  return app;
}

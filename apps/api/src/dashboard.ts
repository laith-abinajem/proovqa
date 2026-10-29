// Static pages: the web app (apps/web, built to apps/web/dist) and the ProovBot page.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url));

/** The built app's index.html, or a clear message when it has not been built yet. */
export function appIndexHtml(): string {
  const index = `${WEB_DIST}/index.html`;
  if (existsSync(index)) return readFileSync(index, 'utf8');
  return '<!doctype html><meta charset="utf-8"><title>Proov</title><body style="font-family:system-ui;background:#000;color:#eee;padding:40px"><h1>The dashboard is not built yet</h1><p>Run <code>pnpm --filter @proov/web build</code> (or <code>pnpm dev</code>, which builds it) and reload.</p></body>';
}

export const BOT_HTML = readFileSync(new URL('../public/bot.html', import.meta.url), 'utf8');

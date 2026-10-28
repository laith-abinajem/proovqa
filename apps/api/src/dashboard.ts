// Static pages in apps/api/public (vanilla HTML/JS, no build step).
import { readFileSync } from 'node:fs';

export const DASHBOARD_HTML = readFileSync(new URL('../public/dashboard.html', import.meta.url), 'utf8');
export const BOT_HTML = readFileSync(new URL('../public/bot.html', import.meta.url), 'utf8');

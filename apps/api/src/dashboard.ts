// The dashboard is a static page in apps/api/public/dashboard.html (vanilla JS, no build step).
import { readFileSync } from 'node:fs';

export const DASHBOARD_HTML = readFileSync(new URL('../public/dashboard.html', import.meta.url), 'utf8');

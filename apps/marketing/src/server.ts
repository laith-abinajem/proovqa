// Proov's website on this machine. Run: pnpm --filter @proov/marketing start (pnpm dev starts it too).
import { loadSiteConfig } from '@proov/config';
import { buildSite } from './site.js';

const cfg = loadSiteConfig();
const app = buildSite({ appUrl: cfg.PUBLIC_BASE_URL, siteUrl: cfg.SITE_URL });
try {
  await app.listen({ port: cfg.SITE_PORT, host: '0.0.0.0' });
} catch (e) {
  console.error(`  Proov's website could not listen on port ${cfg.SITE_PORT}: ${(e as Error).message}`);
  process.exit(1);
}
console.log(`\n  Proov website → http://localhost:${cfg.SITE_PORT}`);

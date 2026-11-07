// Is a URL on the customer's site? Credentials Proov sends for the site — the firewall bypass
// header, the staging password, a test login's session — go only to the site's own host and its
// subdomains, never to the CDNs, analytics or payment hosts a page also talks to.

const bare = (h: string) => h.toLowerCase().replace(/^www\./, '');

/** True when `url` is on `site` (a URL or host), "www." ignored, subdomains included. */
export function isOnSite(url: string, site: string): boolean {
  try {
    const host = bare(new URL(url).hostname);
    const siteHost = bare(/^https?:\/\//i.test(site) ? new URL(site).hostname : site);
    return host === siteHost || host.endsWith(`.${siteHost}`);
  } catch {
    return false;
  }
}

/** True when the site's own secrets (bypass header, staging password) may go with a request to `url`: it is on the
 *  site, and on the scheme of the saved address, so an https site's secrets never travel as plain text. */
export function carriesSiteSecrets(url: string, site: string): boolean {
  if (!isOnSite(url, site)) return false;
  try {
    return new URL(url).protocol === new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).protocol;
  } catch {
    return false;
  }
}

/** Why this local file may not be scanned, or null. A file is read on the machine that runs the scan, so only on
 *  one trusted for local development (`allowed`), and only a web page: never a key, a setting or a system file. */
export function localFileRefusal(target: string, allowed: boolean): string | null {
  if (!allowed) return 'only http(s) addresses can be scanned: enter the full address, starting with https://';
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return 'only http(s) addresses or local files can be scanned';
  return /\.html?$/i.test(target) ? null : 'only a web page (a .html or .htm file) can be scanned from this machine';
}

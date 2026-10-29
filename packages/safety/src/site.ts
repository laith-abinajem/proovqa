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

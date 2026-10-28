// robots.txt + sitemap parsing.

export interface Robots {
  found: boolean;
  disallowAll: boolean;
  disallow: string[]; // for User-agent: *
  sitemaps: string[];
}

export function parseRobots(text: string): Robots {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim());
  const disallow: string[] = [];
  const sitemaps: string[] = [];
  let inStar = false;
  for (const l of lines) {
    const m = l.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const val = m[2]!.trim();
    if (key === 'user-agent') inStar = val === '*';
    else if (key === 'disallow' && inStar && val) disallow.push(val);
    else if (key === 'sitemap' && val) sitemaps.push(val);
  }
  return { found: true, disallowAll: disallow.includes('/'), disallow, sitemaps };
}

export function isDisallowed(url: string, robots: Robots): boolean {
  if (!robots.found || robots.disallowAll) return false; // disallow-all is reported, not obeyed for own scans
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return false;
  }
  return robots.disallow.some((d) => d !== '/' && path.startsWith(d.replace(/\*.*$/, '')));
}

/** Returns page URLs and nested sitemap URLs from a sitemap or sitemap index. */
export function parseSitemap(xml: string): { urls: string[]; sitemaps: string[] } {
  const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]!.replace(/&amp;/g, '&'));
  const isIndex = /<sitemapindex/i.test(xml);
  return isIndex ? { urls: [], sitemaps: locs } : { urls: locs, sitemaps: [] };
}

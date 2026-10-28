// robots.txt + sitemap parsing.

export interface Robots {
  found: boolean;
  /** `User-agent: *` blocks the whole site — reported as a go-live problem (staging leftover). */
  disallowAll: boolean;
  /** Path rules that apply to us: the ProovBot group if there is one, else the `*` group. */
  disallow: string[];
  sitemaps: string[];
  /** `User-agent: ProovBot` + `Disallow: /` — the owner opted out; we do not scan the site. */
  blocksProov: boolean;
}

/** Our product token in robots.txt (matched case-insensitively, as crawlers do). */
export const ROBOTS_TOKEN = 'proovbot';

interface Group {
  agents: string[];
  disallow: string[];
}

/** RFC 9309 grouping: consecutive User-agent lines share the rules that follow them. */
export function parseRobots(text: string): Robots {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim());
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const l of lines) {
    const m = l.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const val = m[2]!.trim();
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === 'sitemap' && val) sitemaps.push(val);
    else if (key === 'disallow' && val && current) current.disallow.push(val);
  }
  const rulesFor = (pred: (agent: string) => boolean) => groups.filter((g) => g.agents.some(pred)).flatMap((g) => g.disallow);
  const ours = groups.some((g) => g.agents.some((a) => a.includes(ROBOTS_TOKEN)));
  const star = rulesFor((a) => a === '*');
  const disallow = ours ? rulesFor((a) => a.includes(ROBOTS_TOKEN)) : star;
  return { found: true, disallowAll: star.includes('/'), disallow, sitemaps, blocksProov: ours && disallow.includes('/') };
}

export function isDisallowed(url: string, robots: Robots): boolean {
  // A blanket `Disallow: /` for every bot is reported as a go-live problem, not obeyed (the
  // customer asked us to check their own site); every narrower rule is obeyed.
  if (!robots.found) return false;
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

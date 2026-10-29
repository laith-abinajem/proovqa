// robots.txt + sitemap parsing.

export interface Robots {
  found: boolean;
  /** `User-agent: *` blocks the whole site — reported as a go-live problem (staging leftover). */
  disallowAll: boolean;
  /** Rules that apply to us: the ProovBot group if there is one, else the `*` group. */
  disallow: string[];
  allow: string[];
  /** True when the rules come from a `User-agent: ProovBot` group (obeyed in full). */
  ownGroup: boolean;
  sitemaps: string[];
  /** `User-agent: ProovBot` + `Disallow: /` with no `Allow` — the owner opted out; we do not scan. */
  blocksProov: boolean;
  /** Named crawlers (lower case) whose own group blocks the whole site: `Disallow: /`, no `Allow`. */
  blockedAgents: string[];
}

/** Our product token in robots.txt (matched case-insensitively, as crawlers do). */
export const ROBOTS_TOKEN = 'proovbot';

interface Group {
  agents: string[];
  disallow: string[];
  allow: string[];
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
        current = { agents: [], disallow: [], allow: [] };
        groups.push(current);
      }
      current.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === 'sitemap' && val) sitemaps.push(val);
    else if (key === 'disallow' && val && current) current.disallow.push(val);
    else if (key === 'allow' && val && current) current.allow.push(val);
  }
  const pick = (pred: (agent: string) => boolean) => {
    const gs = groups.filter((g) => g.agents.some(pred));
    return { disallow: gs.flatMap((g) => g.disallow), allow: gs.flatMap((g) => g.allow) };
  };
  const ownGroup = groups.some((g) => g.agents.some((a) => a.includes(ROBOTS_TOKEN)));
  const star = pick((a) => a === '*');
  const rules = ownGroup ? pick((a) => a.includes(ROBOTS_TOKEN)) : star;
  return {
    found: true,
    disallowAll: star.disallow.includes('/'),
    ...rules,
    ownGroup,
    sitemaps,
    blocksProov: ownGroup && rules.disallow.includes('/') && rules.allow.length === 0,
    blockedAgents: [...new Set(groups.filter((g) => g.disallow.includes('/') && !g.allow.length).flatMap((g) => g.agents.filter((a) => a !== '*')))],
  };
}

const escapeRe = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

/** RFC 9309 path pattern: `*` matches any characters, a trailing `$` anchors the end. */
export function robotsPatternMatches(pattern: string, pathAndQuery: string): boolean {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern).split('*').map(escapeRe).join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`).test(pathAndQuery);
}

/** RFC 9309 matching: the longest matching rule wins, and `Allow` wins a tie.
 *  A blanket `Disallow: /` in the `*` group is reported as a go-live problem rather than obeyed
 *  (the customer asked us to check the site); every other rule is obeyed, and a ProovBot group
 *  is obeyed in full. */
export function isDisallowed(url: string, robots: Robots): boolean {
  if (!robots.found) return false;
  let target: string;
  try {
    const u = new URL(url);
    target = u.pathname + u.search;
  } catch {
    return false;
  }
  let bestLen = -1;
  let bestAllow = true;
  const rules: [string, boolean][] = [...robots.allow.map((p): [string, boolean] => [p, true]), ...robots.disallow.map((p): [string, boolean] => [p, false])];
  for (const [pattern, allow] of rules) {
    if (!allow && pattern === '/' && !robots.ownGroup) continue;
    if (!robotsPatternMatches(pattern, target)) continue;
    if (pattern.length > bestLen || (pattern.length === bestLen && allow)) {
      bestLen = pattern.length;
      bestAllow = allow;
    }
  }
  return bestLen >= 0 && !bestAllow;
}

/** Returns page URLs and nested sitemap URLs from a sitemap or sitemap index. */
export function parseSitemap(xml: string): { urls: string[]; sitemaps: string[] } {
  const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]!.replace(/&amp;/g, '&'));
  const isIndex = /<sitemapindex/i.test(xml);
  return isIndex ? { urls: [], sitemaps: locs } : { urls: locs, sitemaps: [] };
}

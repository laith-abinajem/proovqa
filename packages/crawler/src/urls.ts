// URL helpers: normalisation, same-site checks, route patterns (template clustering).

const SKIP_EXT = /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|bmp|zip|rar|7z|gz|tar|mp4|mp3|wav|avi|mov|webm|css|js|mjs|map|json|xml|txt|csv|woff2?|ttf|otf|eot|docx?|xlsx?|pptx?|apk|dmg|exe)$/i;
const TRACKING = /^(utm_|fbclid$|gclid$|gbraid$|wbraid$|mc_|_ga$|_gl$|ref$|ref_src$|igshid$|msclkid$)/i;

/** #/patients and #!/patients are a page of a single-page app; #top is a place on the page. */
const HASH_ROUTE = /^#!?\//;

export function normalizeUrl(href: string, base?: string): string | null {
  const h = href.trim();
  if (!h || /^(mailto:|tel:|javascript:|data:|sms:|whatsapp:|#(?![!/]))/i.test(h)) return null;
  try {
    const u = base ? new URL(h, base) : new URL(h);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    // Cloudflare's hidden email address: its script makes the link a mailto: in the visitor's browser.
    if (u.pathname === '/cdn-cgi/l/email-protection') return null;
    if (!HASH_ROUTE.test(u.hash)) u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    u.hostname = u.hostname.toLowerCase();
    return u.toString();
  } catch {
    return null;
  }
}

export function isAsset(url: string): boolean {
  try {
    return SKIP_EXT.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, '');

export function sameSite(a: string, b: string): boolean {
  try {
    return bareHost(new URL(a).hostname) === bareHost(new URL(b).hostname);
  } catch {
    return false;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** /products/blue-shirt-123 -> /products/:slug ; /orders/42 -> /orders/:id */
const routeOf = (path: string): string =>
  path
    .split('/')
    .filter(Boolean)
    .map((s) => {
      const d = decodeURIComponent(s);
      if (/^\d+$/.test(d) || UUID.test(d)) return ':id';
      if (/^[0-9a-f]{16,}$/i.test(d)) return ':id';
      if (d.length >= 12 && /[-_]/.test(d)) return ':slug';
      if (/\d/.test(d) && /[a-z]/i.test(d) && d.length >= 8) return ':slug';
      // non-latin slugs (Arabic product names) are slugs too
      if (/[^\x00-\x7F]/.test(d) && d.length >= 6) return ':slug';
      return d.toLowerCase();
    })
    .join('/');

/** The kind of page an address is, by its path; an address after #/ is a page of its own. */
export function routePattern(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  const path = `/${routeOf(u.pathname)}`;
  return HASH_ROUTE.test(u.hash) ? `${path}#/${routeOf(u.hash.replace(/^#!?/, ''))}` : path;
}

/** Sections with at least this many sibling URLs (`/products/a`, `/products/b`, …) are one
 *  kind of page, even when the slugs look like plain words (`/products/st6104`). */
export const SECTION_MIN_SIBLINGS = 5;

const sectionKey = (segs: string[]) => `${segs[0]!.toLowerCase()}|${segs.length}`;

/** Count one discovered URL in its section (first path segment + depth). */
export function noteSection(sections: Map<string, number>, url: string): void {
  try {
    const segs = new URL(url).pathname.split('/').filter(Boolean);
    if (segs.length >= 2) sections.set(sectionKey(segs), (sections.get(sectionKey(segs)) ?? 0) + 1);
  } catch {
    /* not a URL */
  }
}

/** Page kind: the route pattern, generalised to `/section/*` when the section has many siblings. */
export function pageKind(url: string, sections: Map<string, number>): string {
  const p = routePattern(url);
  let segs: string[];
  try {
    segs = new URL(url).pathname.split('/').filter(Boolean);
  } catch {
    return p;
  }
  if (segs.length >= 2 && (sections.get(sectionKey(segs)) ?? 0) >= SECTION_MIN_SIBLINGS) {
    return '/' + segs[0]!.toLowerCase() + '/*'.repeat(segs.length - 1);
  }
  return p;
}

const CRITICAL = /\/(login|signin|sign-in|signup|sign-up|register|cart|basket|checkout|contact|pricing|plans|account|book|booking|order|pay|payment|support)(\/|$)/i;

export function isCriticalPath(url: string): boolean {
  try {
    const p = new URL(url).pathname;
    return p === '/' || p === '' || CRITICAL.test(p);
  } catch {
    return false;
  }
}

/** Cheap template fingerprint: hash of the body's tag skeleton (text removed). */
export function skeletonHash(html: string): string {
  const body = html.split(/<body[^>]*>/i)[1] ?? html;
  const tags = (body.match(/<([a-z][a-z0-9-]*)/gi) ?? []).slice(0, 400).join('');
  let h = 5381;
  for (let i = 0; i < tags.length; i++) h = ((h << 5) + h + tags.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

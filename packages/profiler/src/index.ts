// Site profiler (AI-free). Decides which test pack runs: P1 small page, P2 content site,
// P3 e-commerce, P4 app/SaaS — plus platform, locales and signals. A site can carry more
// than one profile (e.g. a SaaS marketing site = P2 + P4).

import { parse } from 'node-html-parser';

export type Profile = 'P1' | 'P2' | 'P3' | 'P4';

export interface SiteProfile {
  profiles: Profile[];
  primary: Profile;
  platform: string | null;
  frameworks: string[];
  locales: string[];
  primaryLocale: string;
  rtl: boolean;
  pageCount: number;
  signals: {
    hasLoginForm: boolean;
    hasSignup: boolean;
    hasCart: boolean;
    hasProductSchema: boolean;
    paymentProviders: string[];
    forms: number;
    spa: boolean;
  };
}

const PLATFORMS: Array<[string, RegExp]> = [
  ['Salla', /salla\.sa|cdn\.salla|salla-/i],
  ['Zid', /zid\.store|zidcdn|zid-/i],
  ['Shopify', /cdn\.shopify\.com|shopify\.theme|Shopify\.shop/i],
  ['WooCommerce', /woocommerce|wc-ajax|wp-content\/plugins\/woocommerce/i],
  ['Magento', /mage\/cookies|Magento_|static\/version/i],
  ['BigCommerce', /bigcommerce\.com|stencil-utils/i],
  ['Wix', /wix\.com|wixstatic|_wixCssImports/i],
  ['Squarespace', /squarespace\.com|static1\.squarespace/i],
  ['Webflow', /webflow\.(com|io)|data-wf-page/i],
  ['WordPress', /wp-content|wp-includes|wp-json/i],
  ['Framer', /framerusercontent|framer\.com\/m\//i],
];

const FRAMEWORKS: Array<[string, RegExp]> = [
  ['Next.js', /__NEXT_DATA__|\/_next\/static/],
  ['Nuxt', /__NUXT__|\/_nuxt\//],
  ['React', /data-reactroot|react-dom|__REACT_DEVTOOLS/],
  ['Vue', /data-v-[0-9a-f]{6,}|vue(\.runtime)?(\.min)?\.js/],
  ['Angular', /ng-version=|ng-app/],
  ['Svelte', /svelte-[a-z0-9]{6,}|__sveltekit/],
];

const PAYMENTS: Array<[string, RegExp]> = [
  ['Stripe', /js\.stripe\.com|stripe\.network/i],
  ['PayPal', /paypal\.com\/sdk|paypalobjects/i],
  ['Moyasar', /moyasar/i],
  ['Tabby', /tabby\.ai|checkout\.tabby/i],
  ['Tamara', /tamara\.co|cdn\.tamara/i],
  ['HyperPay', /hyperpay|oppwa\.com/i],
  ['Checkout.com', /checkout\.com|cko-/i],
  ['PayTabs', /paytabs/i],
  ['Apple Pay', /apple-pay|applepay/i],
];

/** Below this many links, a page's own HTML is likely only a shell its scripts draw the page into. */
export const FEW_LINKS = 5;

export function profileSite(homeHtml: string, discoveredUrls: string[] = []): SiteProfile {
  const root = parse(homeHtml);
  const lowerHtml = homeHtml;

  const platform = PLATFORMS.find(([, re]) => re.test(lowerHtml))?.[0] ?? null;
  const frameworks = FRAMEWORKS.filter(([, re]) => re.test(lowerHtml)).map(([n]) => n);
  const paymentProviders = PAYMENTS.filter(([, re]) => re.test(lowerHtml)).map(([n]) => n);

  const htmlEl = root.querySelector('html');
  const primaryLocale = (htmlEl?.getAttribute('lang') ?? 'en').toLowerCase().split('-')[0] ?? 'en';
  const rtl = htmlEl?.getAttribute('dir') === 'rtl' || /^(ar|he|fa|ur)$/.test(primaryLocale);
  const hreflangs = root
    .querySelectorAll('link[rel="alternate"][hreflang]')
    .map((l) => (l.getAttribute('hreflang') ?? '').toLowerCase().split('-')[0] ?? '')
    .filter((l) => l && l !== 'x');
  const text = root.text;
  const arabicRatio = (text.match(/[؀-ۿ]/g)?.length ?? 0) / Math.max(1, text.length);
  const locales = [...new Set([primaryLocale, ...hreflangs, ...(arabicRatio > 0.05 ? ['ar'] : [])])];

  const forms = root.querySelectorAll('form').length;
  const hasPassword = root.querySelectorAll('input[type="password"]').length > 0;
  const allLinks = [
    ...root.querySelectorAll('a[href]').map((a) => (a.getAttribute('href') ?? '').toLowerCase()),
    ...discoveredUrls.map((u) => u.toLowerCase()),
  ];
  const linkText = root.querySelectorAll('a,button').map((n) => n.text.trim().toLowerCase()).join(' | ');
  const hasLoginForm = hasPassword || allLinks.some((h) => /\/(login|signin|sign-in|account\/login|auth)/.test(h));
  const hasSignup = allLinks.some((h) => /\/(signup|sign-up|register|join)/.test(h)) || /sign up|get started|تسجيل|إنشاء حساب/.test(linkText);
  const hasCart =
    allLinks.some((h) => /\/(cart|basket|checkout|bag)(\b|\/|$)/.test(h)) || /add to cart|أضف إلى السلة|السلة/.test(linkText);
  const hasProductSchema = /"@type"\s*:\s*"(Product|Offer)"/.test(lowerHtml) || root.querySelectorAll('[itemtype*="Product"]').length > 0;
  const spa = frameworks.some((f) => ['Next.js', 'Nuxt', 'React', 'Vue', 'Angular', 'Svelte'].includes(f)) &&
    root.querySelectorAll('a[href]').length < FEW_LINKS;

  const pageCount = Math.max(1, discoveredUrls.length);
  const profiles: Profile[] = [];
  if (hasCart || hasProductSchema || ['Shopify', 'Salla', 'Zid', 'WooCommerce', 'Magento', 'BigCommerce'].includes(platform ?? '')) {
    profiles.push('P3');
  }
  if (hasLoginForm && (hasSignup || /dashboard|app\./.test(allLinks.join(' ')))) profiles.push('P4');
  if (pageCount > 15) profiles.push('P2');
  if (profiles.length === 0) profiles.push(pageCount <= 15 ? 'P1' : 'P2');

  const order: Profile[] = ['P4', 'P3', 'P2', 'P1'];
  const primary = order.find((p) => profiles.includes(p)) ?? 'P1';

  return {
    profiles: [...new Set(profiles)],
    primary,
    platform,
    frameworks,
    locales,
    primaryLocale,
    rtl,
    pageCount,
    signals: { hasLoginForm, hasSignup, hasCart, hasProductSchema, paymentProviders, forms, spa },
  };
}

const SHOWN_FIELD = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="reset"]), select, textarea';
const MAX_WALL_LINKS = 8;

/** A page that only asks for a password before showing the site (a staging or pre-launch lock): a form whose one
 *  field is a password, on a page with almost no links. A login also names the account; a reset asks twice. */
export function isPasswordWall(html: string): boolean {
  if (!/type\s*=\s*["']?password/i.test(html)) return false;
  const root = parse(html);
  if (root.querySelectorAll('a[href]').length > MAX_WALL_LINKS) return false;
  const holders = root.querySelectorAll('form');
  return (holders.length ? holders : [root]).some((holder) => {
    const fields = holder.querySelectorAll(SHOWN_FIELD);
    return fields.length === 1 && (fields[0]!.getAttribute('type') ?? '').toLowerCase() === 'password';
  });
}

/** What each `<meta name="…">` of that name says in the page's head: real elements only, never text in a comment, a
 *  script or another tag's attribute. */
export function metaContents(html: string, name: string): string[] {
  return parse(html)
    .querySelectorAll('head meta')
    .filter((m) => m.getAttribute('name')?.toLowerCase() === name.toLowerCase())
    .map((m) => m.getAttribute('content') ?? '');
}

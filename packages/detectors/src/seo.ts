import { parse } from 'node-html-parser';
import { wordsOf } from './text.js';
import type { Detector } from './types.js';

// SEO detector (HTML-level, deterministic). Standards/structure oracle.
export const seoDetector: Detector = (html) => {
  const root = parse(html);
  const out = [];

  const title = root.querySelector('title')?.text.trim();
  if (!title) {
    out.push({
      detector: 'seo',
      ruleId: 'seo-title-missing',
      category: 'seo' as const,
      severity: 'S3' as const,
      oracle: 'standards' as const,
      deterministic: true,
      title: 'Page has no <title>',
      locator: 'head > title',
    });
  }

  const metaDesc = root.querySelector('meta[name="description"]')?.getAttribute('content')?.trim();
  if (!metaDesc) {
    out.push({
      detector: 'seo',
      ruleId: 'seo-meta-description-missing',
      category: 'seo' as const,
      severity: 'S4' as const,
      oracle: 'standards' as const,
      deterministic: true,
      title: 'Page has no meta description',
      locator: 'head > meta[name=description]',
    });
  }

  const h1s = root.querySelectorAll('h1');
  if (h1s.length === 0) {
    out.push({
      detector: 'seo',
      ruleId: 'seo-h1-missing',
      category: 'seo' as const,
      severity: 'S4' as const,
      oracle: 'standards' as const,
      deterministic: true,
      title: 'Page has no <h1>',
      locator: 'h1',
    });
  } else if (h1s.length > 1) {
    out.push({
      detector: 'seo',
      ruleId: 'seo-h1-multiple',
      category: 'seo' as const,
      severity: 'S4' as const,
      oracle: 'standards' as const,
      deterministic: true,
      title: `Page has ${h1s.length} <h1> elements (expected one)`,
      locator: 'h1',
    });
  }

  // Structured data (JSON-LD): what search engines and AI assistants read about the page.
  const data: unknown[] = [];
  root.querySelectorAll('script[type="application/ld+json"]').forEach((block, i) => {
    try {
      data.push(JSON.parse(block.text));
    } catch (e) {
      out.push({
        detector: 'seo',
        ruleId: 'seo-structured-data-invalid',
        category: 'seo' as const,
        severity: 'S3' as const,
        oracle: 'standards' as const,
        deterministic: true,
        title: 'Structured data (JSON-LD) does not parse — search engines and AI assistants ignore it',
        locator: `script[type="application/ld+json"]:nth-of-type(${i + 1})`,
        detail: (e as Error).message.slice(0, 200),
      });
    }
  });
  const prices = structuredPrices(data);
  if (prices.length) {
    const text = shownText(html);
    const missing = prices.filter((p) => !priceForms(p).some((f) => new RegExp(`(?<![\\d.,])${f.replace(/[.,]/g, '\\$&')}(?![\\d])`).test(text)));
    if (missing.length) {
      out.push({
        detector: 'seo',
        ruleId: 'seo-structured-price-mismatch',
        category: 'seo' as const,
        severity: 'S3' as const,
        oracle: 'product' as const,
        deterministic: true,
        needsReview: true,
        title: 'The price in the structured data is not shown on the page',
        locator: 'script[type="application/ld+json"]',
        detail: `Structured data says ${missing.join(', ')}, and the page shows no such price. Search results and AI assistants may quote a wrong price; update the structured data with the price.`,
      });
    }
  }

  return out;
};

/** Every offer price in JSON-LD (Product → offers, any Offer), including @graph lists. */
function structuredPrices(data: unknown[]): number[] {
  const out = new Set<number>();
  const walk = (v: unknown, depth: number) => {
    if (depth > 8 || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    const o = v as Record<string, unknown>;
    const type = ([] as unknown[]).concat(o['@type'] ?? []).map(String);
    if (type.some((t) => /^(Offer|AggregateOffer)$/.test(t))) {
      for (const k of ['price', 'lowPrice']) {
        const n = Number(String(o[k] ?? '').replace(/,/g, ''));
        if (o[k] !== undefined && Number.isFinite(n) && n > 0) out.add(n);
      }
    }
    for (const x of Object.values(o)) walk(x, depth + 1);
  };
  data.forEach((d) => walk(d, 0));
  return [...out].slice(0, 5);
}

/** The page's visible text, with Arabic and Persian digits as Latin ones. */
function shownText(html: string): string {
  const root = parse(html);
  root.querySelectorAll('script, style, noscript, template').forEach((n) => n.remove());
  return wordsOf(root)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\u066b/g, '.')
    .replace(/\u066c/g, ',')
    .replace(/\s+/g, ' ');
}

/** How a price can be written: 1250, 1250.00, 1,250, 1,250.00, 1.250,00, 1250,00. */
function priceForms(p: number): string[] {
  const whole = Math.trunc(p);
  const cents = Math.round((p - whole) * 100);
  const grouped = whole.toLocaleString('en-US');
  const forms = [`${whole}.${String(cents).padStart(2, '0')}`, `${grouped}.${String(cents).padStart(2, '0')}`, `${grouped.replace(/,/g, '.')},${String(cents).padStart(2, '0')}`, `${whole},${String(cents).padStart(2, '0')}`];
  if (!cents) forms.push(String(whole), grouped);
  return [...new Set(forms)];
}

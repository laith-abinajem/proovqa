import { parse } from 'node-html-parser';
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

  return out;
};

import { describe, expect, it } from 'vitest';
import type { PageResult } from '../api.js';
import { buildSiteMap } from './SiteMap.js';

const page = (url: string, findings = 0, role?: string): PageResult => ({ url, title: null, status: findings ? 'issues' : 'pass', depth: 'full', httpStatus: 200, findings, shots: [], ...(role ? { role } : {}) });

describe('buildSiteMap', () => {
  it('groups pages by address, counts pages and pages with findings, problems first', () => {
    const root = buildSiteMap([
      page('https://s.test/'),
      page('https://s.test/products/mug'),
      page('https://s.test/products/shirt', 2),
      page('https://s.test/about'),
      page('https://s.test/account', 1, 'customer'),
    ]);
    expect(root).toMatchObject({ path: '/', total: 5, issues: 2 });
    expect(root.pages.map((p) => p.url)).toEqual(['https://s.test/']);
    expect(root.children.map((c) => c.segment)).toEqual(['account', 'products', 'about']);
    const products = root.children.find((c) => c.segment === 'products')!;
    expect(products).toMatchObject({ path: '/products', total: 2, issues: 1, pages: [] });
    expect(products.children.map((c) => c.path)).toEqual(['/products/shirt', '/products/mug']);
  });
});

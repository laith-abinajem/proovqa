import { describe, expect, it } from 'vitest';
import { href, parseRoute } from './router.js';

const id = '14acabe1-e447-4657-bae5-8d61327f4e9c';

describe('router', () => {
  it('parses every screen and round-trips through href', () => {
    for (const hash of ['#/', '#/new', '#/scans', `#/scan/${id}`, `#/scan/${id}/pages`, '#/issues', '#/sites', '#/monitors', '#/learning', '#/settings']) {
      expect(href(parseRoute(hash))).toBe(hash);
    }
  });
  it('keeps old links working and rejects bad ids', () => {
    expect(parseRoute('#/projects')).toEqual({ name: 'sites' });
    expect(parseRoute('#/patterns')).toEqual({ name: 'learning' });
    expect(parseRoute('#/scan/not-a-uuid').name).toBe('not-found');
    expect(parseRoute('')).toEqual({ name: 'home' });
    expect(parseRoute(`#/scan/${id}/findings?f=abc`)).toEqual({ name: 'scan', id, tab: 'findings' });
  });
});

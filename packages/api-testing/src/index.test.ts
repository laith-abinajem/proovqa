import type { ApiCall } from '@proov/browser';
import { describe, expect, it } from 'vitest';
import { analyzeApi, templatePath, type SeenCall } from './index.js';

const call = (url: string, more: Partial<ApiCall> = {}): ApiCall => ({ method: 'GET', url, status: 200, ms: 120, contentType: 'application/json', bytes: 100, withCookies: false, ...more });
const at = (page: string, c: ApiCall, role?: string): SeenCall => ({ page, call: c, ...(role ? { role } : {}) });

describe('templatePath', () => {
  it('replaces ids, UUIDs, hex and random tokens, and dates — and keeps words', () => {
    expect(templatePath('/api/orders/1234/items/9')).toBe('/api/orders/:id/items/:id');
    expect(templatePath('/api/u/3f2504e0-4f89-11d3-9a0c-0305e82c3301')).toBe('/api/u/:id');
    expect(templatePath('/files/5f1d7a9c0b3e2a1d4c6b8e90')).toBe('/files/:id');
    expect(templatePath('/reports/2026-10-30/summary')).toBe('/reports/:date/summary');
    expect(templatePath('/api/v2/products/featured')).toBe('/api/v2/products/featured');
  });
});

describe('analyzeApi', () => {
  it('one entry per endpoint: calls, statuses, timings, pages, accounts and the merged structure of its successful answers', () => {
    const { endpoints, findings } = analyzeApi([
      at('https://s.test/a', call('https://s.test/api/orders/1?page=1', { ms: 100, shape: { id: 'number', total: 'number' } })),
      at('https://s.test/b', call('https://s.test/api/orders/2', { ms: 300, shape: { id: 'number', note: 'string' } }), 'customer'),
      at('https://s.test/b', call('https://s.test/api/orders/3', { ms: 200, status: 404, shape: { error: 'string' } }), 'customer'),
      at('https://s.test/a', call('https://s.test/api/cart', { method: 'POST', ms: 50 })),
    ]);
    expect(findings).toEqual([]);
    const orders = endpoints.find((e) => e.path === '/api/orders/:id')!;
    expect(orders).toMatchObject({ key: 'GET s.test/api/orders/:id', calls: 3, statuses: { '200': 2, '404': 1 }, p50: 200, p95: 300, pages: ['https://s.test/a', 'https://s.test/b'], roles: ['customer'], query: ['page'] });
    expect(orders.shape).toEqual({ id: 'number', total: 'number', note: 'string' });
    expect(orders.sample).toBe('https://s.test/api/orders/1?page=1');
    expect(endpoints.map((e) => e.key)).toEqual(['GET s.test/api/orders/:id', 'POST s.test/api/cart']);
  });

  it('slow endpoints: one slow call is for review, two are an observation; the threshold is higher for writes', () => {
    const once = analyzeApi([at('p', call('https://s.test/api/slow', { ms: 1500 })), at('p', call('https://s.test/api/slow', { ms: 100 }))]);
    expect(once.findings.map((f) => f.candidate)).toEqual([expect.objectContaining({ ruleId: 'api-slow', needsReview: true, title: 'Slow API endpoint: GET /api/slow', severity: 'S4' })]);
    const twice = analyzeApi([at('p', call('https://s.test/api/slow', { ms: 3500 })), at('p', call('https://s.test/api/slow', { ms: 3200 }))]);
    expect(twice.findings[0]!.candidate).toMatchObject({ observation: true, severity: 'S3', reproductions: 2 });
    expect(twice.findings[0]!.candidate.detail).toContain("curl -X GET 'https://s.test/api/slow'");
    expect(analyzeApi([at('p', call('https://s.test/api/save', { method: 'POST', ms: 1500 }))]).findings).toEqual([]);
  });

  it('error internals, secret fields and credentials in the address are security findings on the page that saw them', () => {
    const { endpoints, findings } = analyzeApi([
      at('https://s.test/x', call('https://s.test/api/boom', { status: 500, stackTrace: 'JavaScript stack trace' }), 'admin'),
      at('https://s.test/y', call('https://s.test/api/me', { secretFields: ['password_hash'], withCookies: true, shape: { email: 'string' } })),
      at('https://s.test/z', call('https://s.test/api/feed?token=redacted', { credentialParams: ['token'] })),
    ]);
    const by = Object.fromEntries(findings.map((f) => [f.candidate.ruleId, f]));
    expect(by['api-error-details']).toMatchObject({ page: 'https://s.test/x', role: 'admin', candidate: { category: 'security', severity: 'S3' } });
    expect(by['api-secret-fields']!.candidate).toMatchObject({ severity: 'S2', title: 'API answer includes secret fields: GET /api/me' });
    expect(by['api-secret-fields']!.candidate.detail).toContain('"password_hash"');
    expect(by['api-secret-fields']!.candidate.detail).toContain("-H 'Cookie: <your session cookie>'");
    expect(by['api-credential-in-url']!.candidate.detail).toContain('"token"');
    // The inventory itself carries no security details.
    expect(JSON.stringify(endpoints)).not.toMatch(/password_hash|stack trace/i);
  });

  it('structure changed since the last scan: removed fields and changed types, for review; nulls and new fields are fine', () => {
    const prev = analyzeApi([at('p', call('https://s.test/api/p/1', { shape: { id: 'number', price: 'number', 'tags[]': 'string', note: 'null' } }))]).endpoints;
    const same = analyzeApi([at('p', call('https://s.test/api/p/2', { shape: { id: 'number', price: 'number', note: 'string', extra: 'boolean' } }))], prev);
    expect(same.findings).toEqual([]);
    const changed = analyzeApi([at('p', call('https://s.test/api/p/2', { shape: { id: 'string' } }))], prev);
    expect(changed.findings[0]!.candidate).toMatchObject({ ruleId: 'api-contract-changed', oracle: 'history', needsReview: true });
    expect(changed.findings[0]!.candidate.detail).toContain('Fields gone: price, note.');
    expect(changed.findings[0]!.candidate.detail).toContain('id number → string');
    // Inside a list: a field gone from the items counts; an empty list this time does not.
    const list = analyzeApi([at('p', call('https://s.test/api/l', { shape: { 'items': 'array', 'items[]': 'object', 'items[].sku': 'string', 'items[].qty': 'number' } }))]).endpoints;
    expect(analyzeApi([at('p', call('https://s.test/api/l', { shape: { items: 'array', 'items[]': 'object', 'items[].sku': 'string' } }))], list).findings[0]!.candidate.detail).toContain('Fields gone: items[].qty.');
    expect(analyzeApi([at('p', call('https://s.test/api/l', { shape: { items: 'array' } }))], list).findings).toEqual([]);
    // An endpoint that only failed this time is not compared.
    expect(analyzeApi([at('p', call('https://s.test/api/p/2', { status: 500, shape: { error: 'string' } }))], prev).findings).toEqual([]);
    // Rate-limited last time, its "error" body is not a field the next scan can miss.
    const limited = analyzeApi([at('p', call('https://s.test/api/s', { shape: { data: 'object' } })), at('p', call('https://s.test/api/s', { status: 429, shape: { error: 'string', message: 'string' } }))]).endpoints;
    expect(analyzeApi([at('p', call('https://s.test/api/s', { shape: { data: 'object' } }))], limited).findings).toEqual([]);
  });
});

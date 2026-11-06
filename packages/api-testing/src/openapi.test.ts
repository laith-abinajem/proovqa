import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readSpec, runSpecChecks, shapeProblems, specOperations } from './openapi.js';

const product = { type: 'object', required: ['id', 'name', 'price'], properties: { id: { type: 'integer' }, name: { type: 'string' }, price: { type: 'number' } } };
const SPEC = {
  openapi: '3.0.3',
  info: { title: 'Shop', version: '1' },
  servers: [{ url: '/api' }],
  security: [{ bearer: [] }],
  components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } }, schemas: { Product: product } },
  paths: {
    '/products': { get: { security: [], responses: { '200': { content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Product' } } } } } } } },
    '/products/{id}': {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', example: 7 } }],
      get: { security: [], responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/Product' } } } } } },
    },
    '/orders': { get: { responses: { '200': { description: 'Orders' } } } },
    '/me': { get: { responses: { '200': { description: 'Me' } } } },
    '/wishlist': { get: { responses: { '200': { description: 'Wishlist' } } } },
    '/stats': { get: { security: [], responses: { '200': { description: 'Stats' } } } },
    '/search': { get: { security: [], parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'x' } } } },
    '/orders/{orderId}': { get: { parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'x' } } } },
    '/cart': { post: { responses: { '200': { description: 'x' } } } },
  },
};

let server: Server;
let base = '';
const seen: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    const json = (status: number, v: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
    switch (req.url) {
      case '/v3/api-docs':
        return json(200, SPEC);
      case '/api/products':
        return json(200, [{ id: 1, name: 'Mug', price: 10 }]);
      case '/api/products/7':
        return json(200, { id: 7, name: 'Mug' }); // price is missing
      case '/api/orders':
        return json(200, [{ id: 1001, total: 25, email: 'someone@example.com' }]); // no login asked
      case '/api/me':
        return json(401, { error: 'unauthorized' });
      case '/api/wishlist':
        return json(200, []); // nothing for a visitor
      case '/api/stats':
        return json(500, { error: 'boom' });
      default:
        return json(404, { error: 'not found' });
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  // fetch keeps connections alive; close() alone waits for them to time out.
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
});

describe('the API description as the oracle', () => {
  it('finds the description, calls only documented reads it can fill, and holds them to it', async () => {
    seen.length = 0;
    const r = await runSpecChecks({ origin: base, fetch, userAgent: 'ProovBot/0.1' });
    expect(r.specUrl).toBe(`${base}/v3/api-docs`);
    expect(r).toMatchObject({ operations: 8, checked: 6 });
    expect(r.skipped).toEqual([
      { path: '/search', reason: 'needs a value for q the description gives no example of' },
      { path: '/orders/{orderId}', reason: 'needs a value for orderId the description gives no example of' },
    ]);
    // Reads only, never the POST, and the path value from the description's example.
    expect(seen.every((s) => s.startsWith('GET '))).toBe(true);
    expect(seen).toContain('GET /api/products/7');
    expect(r.candidates.map((c) => [c.ruleId, c.title])).toEqual([
      ['api-spec-mismatch', '/products/{id} answers differently from its API description'],
      ['api-auth-not-enforced', '/orders answers without a login that the API description requires'],
      ['api-spec-server-error', '/stats fails with a server error'],
    ]);
    const [shape, auth, err] = r.candidates;
    expect(shape!.detail).toContain('required field missing: price');
    expect(auth).toMatchObject({ category: 'security', severity: 'S2', oracle: 'claims', locator: `GET ${base}/api/orders` });
    expect(auth!.detail).toContain('a list of 1');
    expect(auth!.detail).not.toContain('someone@example.com');
    expect(err).toMatchObject({ reproductions: 2, detail: expect.stringContaining('answered 500 and then 500') });
  });

  it('finds nothing to check on a site without a description', async () => {
    const quiet = createServer((_req, res) => res.writeHead(404).end());
    await new Promise<void>((r) => quiet.listen(0, '127.0.0.1', r));
    try {
      const r = await runSpecChecks({ origin: `http://127.0.0.1:${(quiet.address() as AddressInfo).port}`, fetch, userAgent: 'ProovBot/0.1' });
      expect(r).toEqual({ specUrl: null, operations: 0, checked: 0, answered: 0, skipped: [], reads: [], candidates: [] });
    } finally {
      quiet.closeAllConnections();
      await new Promise<void>((r) => quiet.close(() => r()));
    }
  });

  it('Swagger 2: basePath and optional login; never another host', () => {
    const spec = { swagger: '2.0', basePath: '/v1/', security: [{ key: [] }, {}], paths: { '/items': { get: { responses: {} } } } };
    expect(specOperations(spec, 'https://shop.example/swagger.json').ops).toEqual([{ path: '/items', url: 'https://shop.example/v1/items', secured: false, responses: {} }]);
    expect(specOperations({ ...spec, host: 'api.other.example' }, 'https://shop.example/swagger.json')).toEqual({
      ops: [],
      skipped: [{ path: '*', reason: "the API is described on another host (api.other.example); Proov calls only the site's own" }],
    });
    expect(specOperations({ openapi: '3.1.0', servers: [{ url: 'https://api.other.example/v2' }], paths: {} }, 'https://shop.example/openapi.json').skipped[0]!.reason).toContain('another address');
  });

  it('compares structure only: types, list items and required fields', () => {
    const spec = { components: { schemas: { P: product } } };
    expect(shapeProblems(spec, { $ref: '#/components/schemas/P' }, { id: 1, name: 'a', price: 2 })).toEqual([]);
    expect(shapeProblems(spec, { type: 'array', items: { $ref: '#/components/schemas/P' } }, { items: [] })).toEqual(['the answer is an object, documented as an array']);
    expect(shapeProblems(spec, { type: 'array', items: { $ref: '#/components/schemas/P' } }, [{ id: 1 }])).toEqual(['first item: required fields missing: name, price']);
    expect(shapeProblems(spec, { type: 'integer' }, 3)).toEqual([]);
    expect(shapeProblems(spec, undefined, 'anything')).toEqual([]);
  });
});

/** A test server; closes its kept-alive connections so it shuts down at once. */
async function serve(handler: Parameters<typeof createServer>[1]): Promise<{ base: string; close: () => Promise<void> }> {
  const s = createServer(handler);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  return {
    base: `http://127.0.0.1:${(s.address() as AddressInfo).port}`,
    close: async () => {
      s.closeAllConnections();
      await new Promise<void>((r) => s.close(() => r()));
    },
  };
}

// The same shop, described in YAML (status codes as YAML numbers, a list item with a $ref).
const YAML_SPEC = `openapi: 3.0.3
info: { title: Shop, version: '1' }
servers:
  - url: /api
security:
  - bearer: []
paths:
  /products/{id}:
    get:
      security: []
      parameters:
        - { name: id, in: path, required: true, schema: { type: integer, example: 7 } }
      responses:
        200:
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Product' }
  /orders:
    get:
      responses:
        200: { description: Orders }
components:
  schemas:
    Product:
      type: object
      required: [id, name, price]
`;

describe('API descriptions written in YAML', () => {
  it('reads a .yaml description and holds the API to it like a JSON one', async () => {
    const site = await serve((req, res) => {
      const json = (v: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(v));
      if (req.url === '/openapi.yaml') return res.writeHead(200, { 'content-type': 'application/yaml' }).end(YAML_SPEC);
      if (req.url === '/api/products/7') return json({ id: 7, name: 'Mug' });
      if (req.url === '/api/orders') return json([{ id: 1001 }]);
      // Every other address answers the shop's own page, as single-page apps do.
      res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>Shop</title>');
    });
    try {
      const r = await runSpecChecks({ origin: site.base, fetch, userAgent: 'ProovBot/0.1' });
      expect(r).toMatchObject({ specUrl: `${site.base}/openapi.yaml`, operations: 2, checked: 2 });
      expect(r.candidates.map((c) => c.ruleId)).toEqual(['api-spec-mismatch', 'api-auth-not-enforced']);
      expect(r.candidates[0]!.detail).toContain('required field missing: price');
    } finally {
      await site.close();
    }
  });

  it('YAML only at a .yaml / .yml address, never from a page; an alias bomb or a broken file is not a description', () => {
    expect(readSpec('/openapi.yml', 'text/plain', YAML_SPEC)).toMatchObject({ openapi: '3.0.3', paths: { '/orders': { get: { responses: { '200': { description: 'Orders' } } } } } });
    expect(readSpec('/openapi.json', 'text/plain', YAML_SPEC)).toBeUndefined();
    expect(readSpec('/openapi.yaml', 'text/html; charset=utf-8', YAML_SPEC)).toBeUndefined();
    const bomb = ['a: &a [x, x, x, x, x, x, x, x, x]', ...'bcdefgh'.split('').map((k, i) => `${k}: &${k} [${Array(9).fill(`*${'abcdefgh'[i]}`).join(', ')}]`), 'openapi: 3.0.0', 'paths: {}'].join('\n');
    expect(readSpec('/openapi.yaml', 'application/yaml', bomb)).toBeUndefined();
    expect(readSpec('/openapi.yaml', 'application/yaml', 'openapi: 3.0.0\npaths: {\n  /a: [')).toBeUndefined();
    expect(readSpec('/swagger.json', 'application/json', '{"swagger":"2.0","paths":{}}')).toEqual({ swagger: '2.0', paths: {} });
  });

  it('a description over 2 MB is reported as unread, never read in part', async () => {
    const paths = Object.fromEntries(Array.from({ length: 30_000 }, (_, i) => [`/items/${i}`, { get: { security: [], responses: { 200: { description: 'An item' } } } }]));
    const big = JSON.stringify({ openapi: '3.0.3', security: [{ key: [] }], paths });
    expect(big.length).toBeGreaterThan(2_000_000);
    const seen: string[] = [];
    const site = await serve((req, res) => {
      seen.push(req.url ?? '');
      if (req.url === '/openapi.json') return res.writeHead(200, { 'content-type': 'application/json' }).end(big);
      res.writeHead(404).end();
    });
    try {
      const r = await runSpecChecks({ origin: site.base, fetch, userAgent: 'ProovBot/0.1' });
      expect(r).toEqual({
        specUrl: `${site.base}/openapi.json`,
        operations: 0,
        checked: 0,
        answered: 0,
        skipped: [{ path: '*', reason: 'it is larger than 2 MB, the most Proov reads' }],
        reads: [],
        candidates: [],
      });
      expect(seen).toEqual(['/openapi.json']);
    } finally {
      await site.close();
    }
  });
});

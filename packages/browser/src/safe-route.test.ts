import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page, Request, Route } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import { addRoute, safeRoute } from './safe-route.js';

const request = { url: () => 'https://shop.test/api/cart' } as unknown as Request;
const routeWith = (fallback: () => Promise<void>) => ({ fallback: vi.fn(fallback) }) as unknown as Route & { fallback: ReturnType<typeof vi.fn> };

describe('safeRoute', () => {
  it('a request whose page closed meanwhile ends quietly: nothing reaches the process', async () => {
    const route = routeWith(async () => {});
    const handler = safeRoute(async () => {
      throw new Error('route.continue: Target page, context or browser has been closed');
    });
    await expect(handler(route, request)).resolves.toBeUndefined();
    expect(route.fallback).not.toHaveBeenCalled();
  });

  it('any other failure is logged and the request let through, so the page does not wait on it', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const route = routeWith(async () => {});
    await expect(safeRoute(() => Promise.reject(new Error('Unsafe header')))(route, request)).resolves.toBeUndefined();
    expect(route.fallback).toHaveBeenCalledOnce();
    expect(errors.mock.calls[0]![0]).toContain('request handler failed for https://shop.test/api/cart: Unsafe header');
    // Even when letting it through fails too, nothing is thrown.
    const closedLater = routeWith(() => Promise.reject(new Error('Route is already handled!')));
    await expect(safeRoute(() => Promise.reject(new Error('boom')))(closedLater, request)).resolves.toBeUndefined();
    errors.mockRestore();
  });
});

describe('addRoute', () => {
  it('takes off exactly the route it added, and nothing once the page is closed', async () => {
    let closed = false;
    const page = { route: vi.fn(async () => {}), unroute: vi.fn(async () => {}), isClosed: () => closed } as unknown as Page & { route: ReturnType<typeof vi.fn>; unroute: ReturnType<typeof vi.fn> };
    const remove = await addRoute(page, () => {});
    await remove();
    expect(page.unroute).toHaveBeenCalledWith('**/*', page.route.mock.calls[0]![1]);
    closed = true;
    await remove();
    expect(page.unroute).toHaveBeenCalledOnce();
  });

  it('is the only code that takes a route off: a hand-written unroute misses the wrapped handler', () => {
    const root = join(__dirname, '../../..');
    const sources = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : sources(join(dir, e.name))) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
    const files = ['packages', 'apps'].flatMap((top) => readdirSync(join(root, top)).map((d) => join(root, top, d, 'src'))).filter((d) => { try { return readdirSync(d).length > 0; } catch { return false; } }).flatMap(sources);
    expect(files.length).toBeGreaterThan(100);
    const offenders = files.filter((f) => !f.endsWith('safe-route.ts') && /\.unroute\(/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});

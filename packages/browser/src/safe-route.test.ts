import type { Request, Route } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import { safeRoute } from './safe-route.js';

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

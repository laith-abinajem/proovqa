// Playwright re-throws an error from a route handler out of an event listener, where nothing can
// catch it (playwright-core 1.62.1 coreBundle.js: RouteHandler._handleImpl, then the emitter's
// _callHandler), and Node stops on an unhandled rejection. The usual error is harmless: the page
// or context closed while the request was being decided, so continue / abort / fallback has
// nothing left to act on. Every handler goes through safeRoute: a closed target ends that request;
// any other error is logged and the request is let through, so no page waits on a request nobody
// answered.

import type { Page, Request, Route } from 'playwright';

const CLOSED = /has been closed|Target closed|Route is already handled|Request context disposed/i;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function safeRoute(handler: (route: Route, request: Request) => unknown): (route: Route, request: Request) => Promise<void> {
  return async (route, request) => {
    try {
      await handler(route, request);
    } catch (e) {
      if (CLOSED.test(message(e))) return;
      console.error(`[browser] request handler failed for ${request.url().slice(0, 150)}: ${message(e)}`);
      try {
        await route.fallback();
      } catch (again) {
        if (!CLOSED.test(message(again))) console.error(`[browser] could not let ${request.url().slice(0, 150)} through: ${message(again)}`);
      }
    }
  };
}

/** Routes the page's requests through `handler` (by way of safeRoute) and returns what removes that route again:
 *  Playwright removes a route only when given the very function it was added with. */
export async function addRoute(page: Page, handler: (route: Route, request: Request) => unknown): Promise<() => Promise<void>> {
  const routed = safeRoute(handler);
  await page.route('**/*', routed);
  return async () => {
    if (!page.isClosed()) await page.unroute('**/*', routed);
  };
}

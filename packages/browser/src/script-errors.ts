// Whose an uncaught script error is: the site's code, or another party's (a script from another service, a frame the page
// embeds). Playwright gives only the Error, from any frame alike; the stack and Chromium's record of the frame tell them apart.

import type { Page } from 'playwright';
import { isOnSite } from '@proov/safety';

/** An uncaught error as Playwright reports it. */
export interface ScriptError {
  message: string;
  stack: string;
}

export interface ScriptErrors {
  /** Each uncaught error the page or a frame it embeds threw, once per message (a page can throw the same one every frame), in order. */
  all: ScriptError[];
  /** Chromium only: messages of the errors the page's own document threw; the other engines do not say which frame threw. */
  ownDocument?: ReadonlySet<string>;
}

export type ErrorSource = { by: 'site' } | { by: 'third-party'; from: string };

const watched = new WeakMap<Page, Promise<ScriptErrors>>();

/** One record per page, so later callers read the same one; started before the page loads, it holds what the page throws on opening. */
export function watchErrors(page: Page): Promise<ScriptErrors> {
  let errors = watched.get(page);
  if (!errors) {
    errors = start(page);
    watched.set(page, errors);
  }
  return errors;
}

async function start(page: Page): Promise<ScriptErrors> {
  const errors: ScriptErrors = { all: [] };
  const seen = new Set<string>();
  page.on('pageerror', (e) => {
    if (seen.has(e.message)) return;
    seen.add(e.message);
    errors.all.push({ message: e.message, stack: e.stack ?? '' });
  });
  if (page.context().browser()?.browserType().name() === 'chromium') errors.ownDocument = await ownDocumentErrors(page);
  return errors;
}

/** From Chromium's record of the context each exception was thrown in; a cross-site frame runs in another process and is not in it. */
async function ownDocumentErrors(page: Page): Promise<Set<string>> {
  const cdp = await page.context().newCDPSession(page);
  const { frameTree } = await cdp.send('Page.getFrameTree');
  const own = new Set<string>();
  const contexts = new Set<number>();
  cdp.on('Runtime.executionContextCreated', ({ context }) => {
    if (context.auxData?.['frameId'] === frameTree.frame.id && context.auxData['type'] === 'default') contexts.add(context.id);
  });
  cdp.on('Runtime.executionContextDestroyed', ({ executionContextId }) => contexts.delete(executionContextId));
  cdp.on('Runtime.executionContextsCleared', () => contexts.clear());
  cdp.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
    if (exceptionDetails.executionContextId !== undefined && contexts.has(exceptionDetails.executionContextId)) own.add(messageOf(exceptionDetails));
  });
  await cdp.send('Runtime.enable');
  return own;
}

/** The message as Playwright's Chromium exceptionToError words it, so the two records of one error match. */
function messageOf(d: { text: string; exception?: { description?: string; value?: unknown } }): string {
  const raw = d.exception ? d.exception.description || String(d.exception.value) : d.text;
  const lines = raw.split('\n');
  const trace = lines.findIndex((l) => l.startsWith('    at'));
  const named = (trace === -1 ? lines : lines.slice(0, trace)).join('\n');
  const colon = named.indexOf(':');
  return colon !== -1 && colon + 2 <= named.length ? named.substring(colon + 2) : named;
}

/** The site's when its code is anywhere on the stack (a library it calls may throw for it), or when no script is named and its own
 *  document threw it (or the engine cannot say); another party's when every script named is another host's, or an embedded frame threw it. */
export function sourceOf(e: ScriptError, pageUrl: string, errors: Pick<ScriptErrors, 'ownDocument'>): ErrorSource {
  // The message can hold addresses of its own (a selector built from the page's address): only the trace after it names scripts.
  const at = e.message ? e.stack.indexOf(e.message) : -1;
  const trace = at === -1 ? e.stack : e.stack.slice(at + e.message.length);
  const scripts = Array.from(trace.matchAll(/\bhttps?:\/\/[^\s)]+/g), (m) => m[0]);
  if (scripts.some((s) => isOnSite(s, pageUrl))) return { by: 'site' };
  if (scripts.length) return { by: 'third-party', from: new URL(scripts[0]!).hostname };
  if (errors.ownDocument && !errors.ownDocument.has(e.message)) return { by: 'third-party', from: 'an embedded frame' };
  return { by: 'site' };
}

// A page that traps the Back button (page pass, full pages): opened fresh, a page has one history
// entry; one that adds its own (history.pushState, a hash redirect) so that Back leaves the
// visitor on the same page keeps them from leaving. A known annoyance in the public trackers Proov
// learned from (docs/research/public-issues). Confirmed on a fresh load before it counts. AI-free.

import type { Page } from 'playwright';
import type { DetectorCandidate } from './browser-types.js';
import { inPage } from './in-page.js';

const historyLength = inPage(() => history.length);

/** A new tab holds two entries once it opens a page: its blank start and the page. */
const FRESH_TAB = 2;

/** The page itself, without the part after "#": Back to another "#…" of it stays on it. */
const sameDocument = (a: string, b: string) => a.split('#')[0] === b.split('#')[0];

/** What one freshly opened page shows: Back leaves it, or keeps the visitor on it after the
 *  page put `added` entries of its own in the history. */
async function tryBack(page: Page): Promise<{ trapped: false; moved: boolean } | { trapped: true; added: number }> {
  const added = (await page.evaluate(historyLength)) - FRESH_TAB;
  if (added < 1) return { trapped: false, moved: false };
  const before = page.url();
  await page.goBack({ waitUntil: 'domcontentloaded', timeout: 8000 }).catch(() => null);
  // A page that sends the visitor straight back (a redirect on load) takes a moment.
  await page.waitForTimeout(1000);
  return sameDocument(page.url(), before) ? { trapped: true, added } : { trapped: false, moved: true };
}

export function backFinding(added: number, reproductions: number): DetectorCandidate {
  return {
    detector: 'back-button',
    ruleId: 'ui-back-button-trapped',
    category: 'functional',
    severity: 'S3',
    oracle: 'purpose',
    deterministic: false,
    reproductions,
    title: 'The Back button does not leave the page',
    locator: 'page',
    detail: `Opened fresh, the page put ${added} entr${added === 1 ? 'y' : 'ies'} of its own in the browser history; pressing Back left the visitor on the same page.`,
  };
}

/** Back on a freshly opened page must leave it; tried again in a new tab before it counts.
 *  Run first on a page (no other check has navigated it yet); the page is loaded again at `url`
 *  when Back moved it. */
export async function checkBackButton(page: Page, url: string): Promise<DetectorCandidate[]> {
  const first = await tryBack(page);
  if (!first.trapped) {
    if (first.moved) await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    return [];
  }
  let reproductions = 1;
  try {
    const fresh = await page.context().newPage();
    try {
      await fresh.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await fresh.waitForTimeout(1000);
      if ((await tryBack(fresh)).trapped) reproductions = 2;
    } finally {
      await fresh.close();
    }
  } catch {
    // The second load did not finish: what was seen once stays "needs review".
  }
  return [backFinding(first.added, reproductions)];
}

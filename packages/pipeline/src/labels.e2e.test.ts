// End to end: a field with no label is reported once, by axe or by the HTML rule, never both, as a scan
// reads a page (axe in the browser, then the HTML rule on what the page holds). Needs Chromium.

import { BrowserSession, runAxe } from '@proov/browser';
import { runPageDetectors } from '@proov/detectors';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const session = new BrowserSession();
beforeAll(() => session.open(), 60_000);
afterAll(() => session.close());

const FIELDS: [kind: string, field: string, by: 'the HTML rule' | 'axe' | 'neither'][] = [
  ['a box with no label markup', '<input type="text" name="q">', 'the HTML rule'],
  ['a box whose title is blank', '<input type="text" name="q" title=" ">', 'the HTML rule'],
  ['a box whose label names nothing', '<label for="mail"></label><input id="mail" type="email">', 'axe'],
  ['a box labelled by an element that is not there', '<input type="text" name="q" aria-labelledby="gone">', 'axe'],
  ['a text area', '<textarea name="note"></textarea>', 'axe'],
  ['a box named by its placeholder', '<input type="text" name="q" placeholder="Search">', 'neither'],
  ['a box inside its label', '<label>Search <input type="text" name="q"></label>', 'neither'],
];

describe('an unlabelled field is reported once', () => {
  it.each(FIELDS)('%s (%s): by %s', async (_, field, by) => {
    const ctx = await session.newContext({ allowPrivate: true });
    try {
      const page = await ctx.newPage();
      await page.setContent(`<!doctype html><html lang="en"><head><title>Form</title></head><body><main><h1>Form</h1>${field}</main></body></html>`);
      const axe = (await runAxe(page)).filter((c) => c.ruleId === 'a11y-label');
      const html = runPageDetectors(await page.content(), { url: page.url(), locale: 'en' }).filter((c) => c.ruleId === 'input-no-label');
      expect({ axe: axe.length, html: html.length }).toEqual({ axe: by === 'axe' ? 1 : 0, html: by === 'the HTML rule' ? 1 : 0 });
    } finally {
      await ctx.close();
    }
  }, 60_000);
});

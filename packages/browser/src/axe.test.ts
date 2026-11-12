import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAxe } from './axe.js';
import { BrowserSession } from './session.js';

const session = new BrowserSession();
beforeAll(() => session.open(), 60_000);
afterAll(() => session.close());

/** axe's "label" finding on a page holding `fields`, if it makes one. */
async function labelFinding(fields: string) {
  const ctx = await session.newContext({ allowPrivate: true });
  try {
    const page = await ctx.newPage();
    await page.setContent(`<!doctype html><html lang="en"><head><title>Form</title></head><body><main><h1>Form</h1>${fields}</main></body></html>`);
    return (await runAxe(page)).filter((c) => c.ruleId === 'a11y-label');
  } finally {
    await ctx.close();
  }
}

describe('a field with no label is reported once, not by axe and the HTML rule both', () => {
  it('leaves boxes with no label markup to the HTML rule, which names each one', async () => {
    expect(await labelFinding('<input type="text" name="q"><input type="number" class="quantity" value="1">')).toEqual([]);
  }, 60_000);

  it('still reports what the HTML rule does not judge: a text area, and a box whose label names nothing', async () => {
    expect(await labelFinding('<input type="text" name="q"><textarea name="note"></textarea>')).toEqual([expect.objectContaining({ locator: 'textarea' })]);
    expect(await labelFinding('<input type="text" name="q"><label for="mail"></label><input id="mail" type="email">')).toEqual([expect.objectContaining({ locator: '#mail' })]);
  }, 60_000);
});

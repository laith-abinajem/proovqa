import { describe, expect, it } from 'vitest';
import { engineGapFinding, missingIn } from './engine-gaps.js';

const chrome = ['Home', 'Shop', 'Add to cart', 'Checkout', 'Search', 'Contact us', 'Log in', 'Menu'];

describe('controls Chrome shows that another engine does not', () => {
  it('a few labels apart, or the same ones in other case and spacing, is no gap', () => {
    expect(missingIn(chrome, chrome.map((l) => l.toUpperCase()))).toEqual([]);
    expect(missingIn(chrome, chrome.slice(0, 6))).toEqual([]);
    expect(missingIn(undefined, chrome)).toEqual([]);
    expect(missingIn(chrome, undefined)).toEqual([]);
  });

  it('three or more, and a quarter of what Chrome shows, is a gap; none at all is the whole page', () => {
    expect(missingIn(chrome, ['Home', 'Shop', 'Search', 'Contact us', 'Log in'])).toEqual(['Add to cart', 'Checkout', 'Menu']);
    expect(missingIn(chrome, [])).toEqual(chrome);
  });

  it('is reported for review, naming the first six', () => {
    const f = engineGapFinding('Firefox', 'desktop', chrome, chrome);
    expect(f).toMatchObject({ ruleId: 'engine-controls-missing', needsReview: true, viewport: 'desktop', title: 'Buttons and links Chrome shows are missing in Firefox' });
    expect(f.detail).toBe('8 of the 8 buttons, links and fields Chrome shows at the same size are not shown in Firefox: "Home", "Shop", "Add to cart", "Checkout", "Search", "Contact us", ….');
  });
});

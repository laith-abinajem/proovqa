import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runBrowserDetectors } from './index.js';

const fileUrl = 'file://' + fileURLToPath(new URL('../../../bugzoo/p1-small/index.html', import.meta.url));

// These run a real headless Chromium, so give them room.
describe('browser detectors vs bug zoo P1', () => {
  it('catches accessibility and responsive issues HTML-only detectors miss', async () => {
    const candidates = await runBrowserDetectors(fileUrl, { locale: 'ar' });
    const ids = new Set(candidates.map((c) => c.ruleId));

    // axe should flag the low-contrast text (.muted = #bbb on white).
    const hasA11y = [...ids].some((id) => id.startsWith('a11y-'));
    expect(hasA11y).toBe(true);

    // the 900px .wide element overflows the 390px mobile viewport.
    expect(ids.has('responsive-overflow')).toBe(true);
  }, 60_000);
}, { timeout: 90_000 });

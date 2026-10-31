// "Not a bug here" lessons: judgements counted per kind of site; a rule people keep rejecting
// on one kind of site is shown there for review, with the reason — and nowhere else.

import { createDb, schema } from '@proov/db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { doubtFor } from './doubts.js';
import type { GroupedFinding } from './findings.js';
import { applyLessons, contextName, contextsOf, countJudgement, notHere } from './lessons.js';
import { TEST_DB_URL } from './test-db.js';

const db = createDb(TEST_DB_URL);

describe('the kind of site', () => {
  it('is the platform and the profile', () => {
    expect(contextsOf({ platform: 'Shopify', primary: 'P3' })).toEqual(['platform:shopify', 'profile:P3']);
    expect(contextsOf({ platform: null, primary: 'P1' })).toEqual(['profile:P1']);
    expect(contextsOf(null)).toEqual([]);
    expect(contextName('platform:salla')).toEqual({ en: 'Salla sites', ar: 'مواقع Salla' });
    expect(contextName('profile:P4').en).toBe('apps and dashboards');
  });
});

describe('when a rule is "not a bug here"', () => {
  it('five rejections, at least three times the confirmations', () => {
    expect(notHere([{ context: 'platform:shopify', rejected: 4, approved: 0 }])).toBeNull();
    expect(notHere([{ context: 'platform:shopify', rejected: 5, approved: 0 }])).toEqual({ kind: 'rejected-here', context: 'platform:shopify', rejected: 5, approved: 0 });
    expect(notHere([{ context: 'platform:shopify', rejected: 8, approved: 3 }])).toBeNull();
    expect(notHere([{ context: 'platform:shopify', rejected: 9, approved: 3 }])?.context).toBe('platform:shopify');
    // The clearest of two kinds of site is named.
    expect(notHere([
      { context: 'profile:P3', rejected: 6, approved: 2 },
      { context: 'platform:shopify', rejected: 7, approved: 0 },
    ])?.context).toBe('platform:shopify');
  });

  it('the reason is what people are shown, in both languages', () => {
    const d = doubtFor('ui-dead-click', 'needs-review', { kind: 'rejected-here', context: 'platform:shopify', rejected: 7, approved: 1 });
    expect(d.en).toBe('On Shopify sites, people marked this check "Not a bug" 7 times (confirmed 1), so Proov shows it here for review, not as a bug. Look at it before you fix it.');
    expect(d.ar).toContain('مواقع Shopify');
  });
});

describe('lessons in a scan', () => {
  const group = (ruleId: string): GroupedFinding => ({ ruleId, pageKeys: [], pageUrls: [], finding: { type: 'bug', confidence: 'high' } as GroupedFinding['finding'] });

  it('counted judgements move a later bug of that rule to review on that kind of site only', async () => {
    const rule = `lesson-${Date.now()}`;
    for (let i = 0; i < 5; i++) await countJudgement(db, rule, ['platform:shopify', 'profile:P3'], null, 'rejected');
    // One taken back: four left — not enough.
    await countJudgement(db, rule, ['platform:shopify', 'profile:P3'], 'rejected', null);
    const four = [group(rule)];
    expect(await applyLessons(db, four, ['platform:shopify'])).toBe(0);
    await countJudgement(db, rule, ['platform:shopify', 'profile:P3'], null, 'rejected');

    const onShopify = [group(rule), group('another-rule')];
    expect(await applyLessons(db, onShopify, ['platform:shopify', 'profile:P3'])).toBe(1);
    expect(onShopify[0]!.finding).toMatchObject({ type: 'needs-review', confidence: 'low' });
    expect(onShopify[0]!.reviewReason).toMatchObject({ kind: 'rejected-here', rejected: 5, approved: 0 });
    expect(onShopify[1]!.finding.type).toBe('bug');

    const elsewhere = [group(rule)];
    expect(await applyLessons(db, elsewhere, ['platform:wordpress', 'profile:P1'])).toBe(0);
    expect(elsewhere[0]!.finding.type).toBe('bug');
    const [row] = await db.select().from(schema.ruleContextStats).where(eq(schema.ruleContextStats.ruleId, rule)).limit(1);
    expect(row!.rejected).toBe(5);
  });
});

import { computeVerdict } from '@proov/core';
import { describe, expect, it } from 'vitest';
import { judgeCheck } from './change.js';
import { buildChecklist } from './checklist.js';
import { groupCandidates } from './findings.js';
import { defaultJourneys, journeyBudget, journeyRefusal, planJourneys } from './journeys.js';
import type { ModelGateway } from './triage.js';

/** A scan where every kind of check ran. */
const RAN = { pages: 3, controls: 4, actionsChecked: 3, entriesReadBack: 1, listsSearched: 1, timesChecked: 2, mediaChecked: 1 };

const O = 'https://shop.test';
const shop = { profiles: ['P1', 'P2', 'P3'] as ('P1' | 'P2' | 'P3' | 'P4')[], primary: 'P3' as const, platform: 'Salla', signals: { hasLoginForm: false, hasSignup: true, hasCart: true, hasProductSchema: true, paymentProviders: [], forms: 2, spa: false } };
const app = { ...shop, profiles: ['P1', 'P4'] as ('P1' | 'P2' | 'P3' | 'P4')[], primary: 'P4' as const, platform: null, signals: { ...shop.signals, hasCart: false, hasLoginForm: true } };
const answer = (text: string | Error): ModelGateway => ({ run: () => (text instanceof Error ? Promise.reject(text) : Promise.resolve({ text })) });

describe('the main journeys', () => {
  it('a larger scan walks more journeys', () => {
    expect([journeyBudget(1), journeyBudget(10), journeyBudget(40), journeyBudget(150)]).toEqual([2, 2, 5, 12]);
  });

  it('plans from the pages each account saw and the menus and dialogs opened inside the app, and walks no more than asked', async () => {
    const prompts: { system: string; prompt: string }[] = [];
    const many = JSON.stringify({ checks: Array.from({ length: 9 }, (_, i) => ({ name: `Journey ${i}`, verify: 'It opens', startUrl: `${O}/app` })) });
    const g: ModelGateway = { run: async (req) => (prompts.push(req), { text: many }) };
    const { journeys } = await planJourneys(g, app, {
      origin: O,
      pages: [{ url: `${O}/app/work-orders`, title: 'Work orders', role: 'owner' }],
      roles: [{ name: 'owner', startUrl: `${O}/app` }],
      max: 4,
      writes: true,
      opens: [{ role: 'owner', url: `${O}/app`, path: ['Click button "Account"'] }],
    });
    expect(journeys).toHaveLength(4);
    expect(prompts[0]!.system).toContain('At most 4 journeys');
    expect(prompts[0]!.prompt).toContain('/app/work-orders — Work orders (signed in as owner)');
    expect(prompts[0]!.prompt).toContain('<inside>\nas owner, on ');
    expect(prompts[0]!.system).toContain('for each main thing the app keeps');
    expect(prompts[0]!.system).toContain('saves it, and ends when the new record shows in its list');
  });

  it('where nothing may be saved, plans each main form filled to the last field and stops before saving', async () => {
    const prompts: { system: string; prompt: string }[] = [];
    const g: ModelGateway = { run: async (req) => (prompts.push(req), { text: '{"checks":[]}' }) };
    await planJourneys(g, app, { origin: O, pages: [], roles: [], max: 4, writes: false });
    expect(prompts[0]!.system).toContain('Proov may not save anything on this site');
    expect(prompts[0]!.system).toContain('without saving');
    expect(prompts[0]!.system).not.toContain('saves it, and ends');
  });

  it('a shop gets the money tour from its home page; an app gets its main area as the first test account', () => {
    expect(defaultJourneys(shop, { origin: O, roles: [] })).toEqual([expect.objectContaining({ name: 'Money tour: from a product to checkout', startUrl: `${O}/`, verify: expect.stringContaining('Stop before paying') })]);
    expect(defaultJourneys(app, { origin: O, roles: [{ name: 'admin', startUrl: `${O}/dashboard` }, { name: 'viewer', startUrl: `${O}/home` }] })).toEqual([
      expect.objectContaining({ name: 'Main area as admin', startUrl: `${O}/dashboard`, role: 'admin' }),
    ]);
    expect(defaultJourneys({ ...app, profiles: ['P1'] }, { origin: O, roles: [] })).toEqual([]);
  });

  it('never presses a control that pays, orders, books or makes an account, judged on the element; links only open pages', () => {
    const button = (name: string) => ({ role: 'button', name });
    for (const name of ['Place order', 'Place an order', 'Pay now', 'Buy now', 'Order now', 'Complete purchase', 'Confirm your order', 'Submit payment', 'PayPal', 'Sign up', 'Sign-up', 'Create a free account', 'Create an account', 'Register', 'Join now', 'Subscribe', 'Start free trial', 'Book now', 'Confirm booking', 'Place  order', 'إتمام الطلب', 'اتمام الطلب', 'ادفع', 'إنشاء حساب', 'انشاء حساب', 'اطلب الآن', 'اشترِ الآن', 'إتمام الدفع', 'سجّل الآن', 'تأكيد الحجز']) {
      expect(journeyRefusal(button(name)), name).toMatch(/never pressed: Proov never pays, orders, books or creates an account/);
    }
    for (const name of ['Add to cart', 'Checkout', 'Proceed to checkout', 'View cart', 'Apply', 'Continue to shipping', 'Sign in', 'تسجيل الدخول', 'أضف إلى السلة', 'Search']) expect(journeyRefusal(button(name)), name).toBeNull();
    expect(journeyRefusal({ role: 'link', name: 'Sign up' })).toBeNull();
    expect(journeyRefusal({ role: 'link', name: 'Pay now' })).not.toBeNull();
    for (const name of ['Buy now', 'Book now', 'Order now', 'اطلب الآن', 'اشترِ الآن']) expect(journeyRefusal({ role: 'link', name }), name).not.toBeNull();
    expect(journeyRefusal({ role: 'link', name: 'Create an account' })).toBeNull();
    for (const name of ['Buy', 'Purchase', 'Upgrade', 'Upgrade plan', 'Upgrade to Pro', 'شراء', 'ترقية']) expect(journeyRefusal(button(name)), name).not.toBeNull();
    for (const name of ['Purchase orders', 'New purchase order', 'أوامر الشراء']) expect(journeyRefusal(button(name)), name).toBeNull();
    expect(journeyRefusal({ role: 'form', name: '/purchase-orders', also: true })).toBeNull();
    expect(journeyRefusal({ role: 'button', name: 'Continue', shown: 'Pay now' })).not.toBeNull();
    for (const name of ['/signup', '/place-order', '/order/place', '/create-account', 'create_account', '/payment/card', 'register-form']) expect(journeyRefusal({ role: 'form', name, also: true }), name).not.toBeNull();
    for (const name of ['/search', '/find', 'site-search', '/cart/update', '/newsletter/topics']) expect(journeyRefusal({ role: 'form', name, also: true }), name).toBeNull();
    // A journey also reads what else describes a control: its label, tooltip, inner labels and address.
    expect(journeyRefusal({ role: 'button', name: 'Continue', more: 'Place order' })).not.toBeNull();
    expect(journeyRefusal({ role: 'button', name: 'Continue', more: '/account/register' })).not.toBeNull();
  });

  it('the planner keeps same-site journeys with known accounts, adds the stop line to a checkout, and drops one that signs up', async () => {
    const reply = JSON.stringify({
      checks: [
        { name: 'Buy a phone case', verify: 'The checkout shows the case and its total', startUrl: `${O}/` },
        { name: 'Sign up for an account', verify: 'A welcome page opens', startUrl: `${O}/register` },
        { name: 'Search the shop', verify: 'Results list matching products', startUrl: `${O}/search` },
        { name: 'Elsewhere', verify: 'x', startUrl: 'https://other.test/' },
        { name: 'Orders as admin', verify: 'The orders list opens', startUrl: `${O}/admin`, role: 'admin' },
        { name: 'As a stranger', verify: 'x', startUrl: `${O}/`, role: 'nobody' },
      ],
    });
    const { journeys, note } = await planJourneys(answer(reply), shop, { origin: O, pages: [{ url: `${O}/`, title: 'Home' }], roles: [{ name: 'admin', startUrl: `${O}/admin` }], max: 3, writes: false });
    expect(note).toBeUndefined();
    expect(journeys.map((j) => j.name)).toEqual(['Buy a phone case', 'Search the shop', 'Orders as admin']);
    expect(journeys.length).toBeLessThanOrEqual(3);
    expect(journeys[0]!.verify).toMatch(/Stop before paying or placing the order/);
    expect(journeys[1]!.verify).not.toMatch(/Stop before/);
    expect(journeys[2]).toMatchObject({ role: 'admin' });
  });

  it('without a usable plan the defaults are walked, and the scan says why', async () => {
    const down = await planJourneys(answer(new Error('This month’s AI allowance is used up')), shop, { origin: O, pages: [], roles: [], max: 3, writes: false });
    expect(down.journeys.map((j) => j.name)).toEqual(['Money tour: from a product to checkout']);
    expect(down.note).toMatch(/AI journey planning was not available \(This month’s AI allowance is used up\)/);
    const unread = await planJourneys(answer('no json'), shop, { origin: O, pages: [], roles: [], max: 3, writes: false });
    expect(unread.journeys).toHaveLength(1);
    expect(unread.note).toBe("The journey plan could not be read, so only the site's default journeys were walked.");
    const twice = `{"checks":[{"name":"Old","verify":"x","startUrl":"${O}/","role":null}]}\n\nWait, I need to correct the role. Corrected output:\n\n{"checks":[{"name":"Search the shop","verify":"It finds the lantern","startUrl":"${O}/search"},{"name":"Open a product","verify":"It shows its price","startUrl":"${O}/"}]}`;
    const corrected = await planJourneys(answer(twice), shop, { origin: O, pages: [], roles: [], max: 3, writes: false });
    expect(corrected.journeys.map((j) => j.name)).toEqual(['Search the shop', 'Open a product']);
    expect(corrected.note).toBeUndefined();
    expect(await planJourneys(answer('no json'), { ...app, profiles: ['P1'] }, { origin: O, pages: [], roles: [], max: 3, writes: false })).toEqual({ journeys: [], note: 'The journey plan could not be read, so no journeys were walked.' });
  });

  it('a pass is looked at again: steps that reached the result another way are not a pass', async () => {
    const said: string[] = [];
    const judge = (text: string): ModelGateway => ({ run: (req) => (said.push(`${req.system}\n${req.prompt}`), Promise.resolve({ text })) });
    const search = { name: 'Search the shop', verify: 'Searching for "lantern" lists the Camping lantern', startUrl: `${O}/search` };
    const detour = ['1. Type "lantern" into textbox "Search"', '2. Click button "Search"', '3. Click link "Home"', '4. Click link "Camping lantern"', '5. Check "Camping lantern" is shown'];
    expect(await judgeCheck(judge('{"tests":false,"why":"the result was found from the home page, not by the search"}'), search, detour, `${O}/p/lantern`)).toEqual({ tests: false, why: 'the result was found from the home page, not by the search' });
    expect(said[0]).toContain('<test>\nName: Search the shop');
    expect(said[0]).toContain('3. Click link "Home"');
    expect(await judgeCheck(judge('{"tests":true}'), search, detour.slice(0, 2), `${O}/search`)).toEqual({ tests: true });
    // No usable answer: the replay's pass stands.
    expect(await judgeCheck(judge('maybe'), search, detour, `${O}/search`)).toBeNull();
    expect(await judgeCheck({ run: () => Promise.reject(new Error('down')) }, search, detour, `${O}/search`)).toBeNull();
  });

  it('the second look knows the pages the test opened and ended on, by path only', async () => {
    const said: string[] = [];
    const judge: ModelGateway = { run: (req) => (said.push(`${req.system}\n${req.prompt}`), Promise.resolve({ text: '{"tests":true}' })) };
    const note = { name: 'Cart note', verify: 'The cart shows the free shipping note', startUrl: `${O}/cart?session=secret1` };
    await judgeCheck(judge, note, ['1. Check "Free shipping" is shown'], `${O}/cart/review?token=secret2#secret3`);
    expect(said[0]).toContain('Opened on: /cart\nEnded on: /cart/review\nSteps:');
    expect(said[0]).toContain('one that opens on the promised page needs no step to get there');
    expect(said[0]).not.toMatch(/secret[123]/);
  });
});

describe('journeys in the go-live checklist', () => {
  const facts = { https: true, ssl: { valid: true, daysLeft: 90 }, httpRedirectsToHttps: true, soft404: false, robotsFound: true, robotsDisallowAll: false, sitemapFound: true, favicon: true, aiCrawlersBlocked: [] as string[], llmsTxt: false };
  const profile = { ...shop, frameworks: [], locales: ['en'], primaryLocale: 'en', rtl: false, pageCount: 5 };
  const ran = (outcome: 'passed' | 'failed' | 'not-verified') => ({ name: 'Money tour', verify: 'x', startUrl: `${O}/`, outcome, steps: [] });
  it('a local address is not judged on https, and a public one still is', () => {
    const https = (over: object) => buildChecklist(groupCandidates([]), { profile, facts: { ...facts, https: false }, homeOk: true, browserRan: true, isFile: false, ran: RAN, ...over }).find((r) => r.key === 'https')!.state;
    expect(https({ localAddress: true })).toBe('not-applicable');
    expect(https({ localAddress: false })).toBe('failed');
    expect(https({})).toBe('failed');
  });

  const flows = (journeys: ReturnType<typeof ran>[], groups = groupCandidates([])) => buildChecklist(groups, { profile, facts, homeOk: true, browserRan: true, isFile: false, ran: RAN, journeys }).find((i) => i.key === 'business-flows');

  it('every journey working passes "Critical flows complete"; one not verified leaves it untested', () => {
    expect(flows([ran('passed')])).toMatchObject({ state: 'passed', note: '1 of 1 main journey(s) work' });
    expect(flows([ran('passed'), ran('not-verified')])).toMatchObject({ state: 'not-testable', note: '1 of 2 main journey(s) work' });
    expect(flows([])).toMatchObject({ state: 'not-testable' });
  });

  it('a journey that failed twice and is still a bug fails it, so the site is Not ready', () => {
    const failed = groupCandidates([
      { detector: 'journeys', ruleId: 'journey-failed', category: 'functional', severity: 'S2', oracle: 'purpose', deterministic: false, reproductions: 2, title: 'A main journey does not work: Money tour', locator: 'journey:0', pageUrl: `${O}/`, pageKey: 'p0', critical: true, viewport: 'desktop', browser: 'chromium', locale: 'en' },
    ]);
    const items = buildChecklist(failed, { profile, facts, homeOk: true, browserRan: true, isFile: false, ran: RAN, journeys: [ran('failed')] });
    expect(items.find((i) => i.key === 'business-flows')?.state).toBe('failed');
    expect(computeVerdict(items, []).verdict).toBe('not-ready');
  });
});

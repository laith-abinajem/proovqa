import { describe, expect, it } from 'vitest';
import { contentDetector } from './content.js';
import { amountsOf, moneyIn, numberOf } from './values.js';

const O = 'https://shop.test';
const values = (text: string) => moneyIn(text).map((a) => [a.value, a.currency]);

describe('numberOf', () => {
  it('reads either way of writing a thousand and a decimal', () => {
    expect(numberOf('120')).toBe(120);
    expect(numberOf('120.50')).toBe(120.5);
    expect(numberOf('120,5')).toBe(120.5);
    expect(numberOf('1,234.50')).toBe(1234.5);
    expect(numberOf('1.234,50')).toBe(1234.5);
    expect(numberOf('1,234')).toBe(1234);
    expect(numberOf('1.234.567')).toBe(1234567);
  });
});

describe('a value a page lost', () => {
  const titleOf = (body: string) => contentDetector(`<!doctype html><html><body><h1>Board</h1><main>${body}</main></body></html>`, { url: `${O}/board`, locale: 'en' });

  it('is found where it shows, however the page is built around it', () => {
    expect(titleOf('<ul><li><a href="/t/1">undefined</a></li></ul>')[0]).toMatchObject({ ruleId: 'content-broken-value', severity: 'S2', title: 'A page shows "undefined" where a value belongs' });
    expect(titleOf('<table><tr><td>Total</td><td>NaN SAR</td></tr></table>')[0]).toMatchObject({ ruleId: 'content-broken-value', title: 'A page shows "NaN" where a value belongs' });
    expect(titleOf('<p>[object Object]</p>')[0]!.ruleId).toBe('content-broken-value');
    expect(titleOf('<span>{{ customer.name }}</span>')[0]!.ruleId).toBe('content-broken-value');
    expect(titleOf('<p>Most viewed</p><span>null</span>')[0]!.ruleId).toBe('content-broken-value');
    expect(titleOf('<h3>Welcome back, null!</h3>')[0]!.ruleId).toBe('content-broken-value');
  });

  it('is not a sentence about code, a code sample, or a word that holds it', () => {
    const sentence = '<p>In JavaScript a variable that was declared and never given a value is undefined until it is assigned.</p>';
    expect(titleOf(sentence).map((c) => [c.ruleId, c.needsReview])).toEqual([['content-placeholder', true]]);
    // A short line of a page about code, as on a release note or an interview-questions page.
    expect(titleOf('<ul><li>Returns null when the list is empty</li></ul>').map((c) => [c.ruleId, c.needsReview])).toEqual([['content-placeholder', true]]);
    expect(titleOf('<code>undefined</code><pre>NaN</pre>')).toEqual([]);
    expect(titleOf('<p>undefined-behavior</p>').map((c) => c.ruleId)).not.toContain('content-broken-value');
    expect(titleOf('<p>BananaNaNa</p>')).toEqual([]);
  });

  it('is not text the page hides, nor the text of a text box', () => {
    const app = '<section class="main"><ul><li><label>{{todo.title}}</label></li></ul></section><p>Lorem ipsum dolor</p>';
    const on = (body: string, shownText: string) => contentDetector(`<!doctype html><html><body><h1>Todos</h1><main>${body}</main></body></html>`, { url: `${O}/todos`, locale: 'en', shownText });
    expect(on(app, 'Todos Double-click to edit a todo')).toEqual([]);
    expect(on(app, 'Todos {{todo.title}} Lorem ipsum dolor')[0]!.ruleId).toBe('content-broken-value');
    expect(on(app, 'Todos LOREM IPSUM DOLOR').map((c) => c.ruleId)).toEqual(['content-placeholder']);
    expect(titleOf('<textarea>{% for person in persons %}<td>{{ person.name }}</td>{% endfor %}</textarea>')).toEqual([]);
  });

  it('a placeholder is found next to other elements, where glued text used to hide it', () => {
    expect(titleOf('<p>lorem ipsum</p><p>Next</p>').map((c) => [c.ruleId, c.needsReview])).toEqual([['content-placeholder', undefined]]);
    expect(titleOf('<h2>Terms</h2><p>This sentence has a stray null value left in it by a broken template somewhere.</p>').map((c) => [c.ruleId, c.needsReview])).toEqual([['content-placeholder', true]]);
  });
});

describe('moneyIn', () => {
  it('finds a currency before or after the number', () => {
    expect(values('Total: 120.00 SAR, or $35 and €30.50')).toEqual([
      [120, 'SAR'],
      [35, 'USD'],
      [30.5, 'EUR'],
    ]);
  });

  it('reads Arabic digits and currency names', () => {
    expect(values('المجموع ١٢٠٫٥٠ ر.س')).toEqual([[120.5, 'SAR']]);
    expect(values('السعر: 75 ريال')).toEqual([[75, 'SAR']]);
    expect(values('الإجمالي ٣٠ د.أ')).toEqual([[30, 'JOD']]);
  });

  it('does not take a count, a year, a phone number or a word for money', () => {
    expect(moneyIn('3 invoices in 2026, call 0791234567, ISAR 12 is a name, 12 SARAH')).toEqual([]);
  });
});

describe('amountsOf', () => {
  const at = (body: string) => amountsOf(`<!doctype html><html><body><nav><a href="/cart">Cart</a> <a href="/deals">Deals from $5</a></nav><main>${body}</main></body></html>`, `${O}/list`);

  it('ties an amount to the link in its table row', () => {
    const page = at('<table><tr><td><a href="/invoices/7">Invoice 7</a></td><td>Acme</td><td>120.00 SAR</td></tr><tr><td><a href="/invoices/8">Invoice 8</a></td><td>Beta</td><td>135.00 SAR</td></tr></table>');
    expect(page.items.map((i) => [i.label, i.href, i.amounts[0]!.value])).toEqual([
      ['Invoice 7', `${O}/invoices/7`, 120],
      ['Invoice 8', `${O}/invoices/8`, 135],
    ]);
  });

  it('ties an amount to the link in its list entry, card or sentence', () => {
    expect(at('<ul><li><a href="/p/1">Lantern</a> — 120 SAR</li></ul>').items[0]).toMatchObject({ label: 'Lantern', href: `${O}/p/1` });
    expect(at('<div class="card"><div><h3><a href="/p/2">Tent</a></h3></div><div><span>640 SAR</span></div></div>').items[0]).toMatchObject({ label: 'Tent' });
    expect(at('<p>Latest: <a href="/invoices/8">Invoice 8</a> — 120.00 SAR</p>').items[0]).toMatchObject({ label: 'Invoice 8' });
  });

  it('counts a card with an image link and a title link as one item, with the better label', () => {
    const page = at('<article><a href="/p/1"><img alt="x"></a><h3><a href="/p/1">Camping lantern</a></h3><p>120 SAR</p></article>');
    expect(page.items.map((i) => i.label)).toEqual(['Camping lantern']);
  });

  it('does not tie a box of many links to one amount', () => {
    expect(at('<div><a href="/a">A</a> <a href="/b">B</a> <a href="/c">C</a> Free shipping over 200 SAR</div>').items).toEqual([]);
  });

  it('leaves out other sites, a link to the page itself, what is hidden, and the menu', () => {
    const page = at('<p><a href="https://else.test/p">Else</a> 10 SAR</p><p><a href="/list#top">Top</a> 20 SAR</p><p hidden><a href="/h">Hidden</a> 30 SAR</p><template><p><a href="/t">T</a> 40 SAR</p></template>');
    expect(page.items).toEqual([]);
    expect(page.all.map((a) => a.value)).toEqual([10, 20]);
  });

  it('has nothing to say about a page with no money', () => {
    expect(at('<p><a href="/a">A</a> 3 items</p>')).toEqual({ items: [], all: [] });
  });
});

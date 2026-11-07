import { amountsOf } from '@proov/detectors';
import { describe, expect, it } from 'vitest';
import { valueDifferences, type PageForValues } from './value-consistency.js';

const O = 'https://shop.test';
const page = (path: string, body: string, role?: string): PageForValues => ({ url: `${O}${path}`, ...(role ? { role } : {}), amounts: amountsOf(`<main>${body}</main>`, `${O}${path}`) });
const row = (id: number, total: string) => `<table><tr><td><a href="/invoices/${id}">Invoice ${id}</a></td><td>${total}</td></tr></table>`;

describe('valueDifferences', () => {
  it('a list and the item’s own page that disagree', () => {
    const diffs = valueDifferences([page('/invoices', row(8, '120.00 SAR')), page('/invoices/8', '<p>Total: 135.00 SAR</p>')]);
    expect(diffs).toEqual([{ label: 'Invoice 8', href: `${O}/invoices/8`, on: `${O}/invoices`, shows: '120.00 SAR', elsewhere: `${O}/invoices/8`, showsThere: '135.00 SAR' }]);
  });

  it('words that lead to several places are a button\'s, and name no item', () => {
    const list = '<table><tr><td><a href="/book/a">Book now</a></td><td>200.00 SAR</td></tr><tr><td><a href="/book/b">Book now</a></td><td>300.00 SAR</td></tr></table>';
    const diffs = valueDifferences([page('/services', list), page('/book/a', '<p>Total: 230.00 SAR</p>')]);
    expect(diffs).toEqual([{ label: '', href: `${O}/book/a`, on: `${O}/services`, shows: '200.00 SAR', elsewhere: `${O}/book/a`, showsThere: '230.00 SAR' }]);
  });

  it('button words that lead one place on each page name no item either', () => {
    const service = (id: string, total: string) => page(`/services/${id}`, `<table><tr><td><a href="/book/${id}">Book now</a></td><td>${total}</td></tr></table>`);
    const diffs = valueDifferences([service('a', '230.00 SAR'), service('b', '330.00 SAR'), page('/book/a', '<p>Total: 200.00 SAR</p>')]);
    expect(diffs).toEqual([{ label: '', href: `${O}/book/a`, on: `${O}/services/a`, shows: '230.00 SAR', elsewhere: `${O}/book/a`, showsThere: '200.00 SAR' }]);
    // An item's own name on two pages leads to one place, and stays.
    expect(valueDifferences([page('/invoices', row(8, '120.00 SAR')), page('/dashboard', row(8, '135.00 SAR'))])[0]!.label).toBe('Invoice 8');
  });

  it('a row that opens by a click, with no link, is paired with the page headed by its name', () => {
    const rows = '<table><thead><tr><th>Invoice</th><th>Amount</th></tr></thead><tbody><tr><td>INV-1001</td><td>1,251.00 SAR</td></tr><tr><td>INV-1002</td><td>480.25 SAR</td></tr></tbody></table>';
    const diffs = valueDifferences([page('/app/invoices', rows), page('/app/invoices/INV-1001', '<h1>INV-1001</h1><p>Amount: 1,250.50 SAR</p>'), page('/app/invoices/INV-1002', '<h1>INV-1002</h1><p>Amount: 480.25 SAR</p>')]);
    expect(diffs).toEqual([{ label: 'INV-1001', href: `${O}/app/invoices/INV-1001`, on: `${O}/app/invoices`, shows: '1,251.00 SAR', elsewhere: `${O}/app/invoices/INV-1001`, showsThere: '1,250.50 SAR' }]);
  });

  it('a row with no link and no page headed by its name is compared with nothing', () => {
    const rows = '<table><tbody><tr><td>Open</td><td>1,251.00 SAR</td></tr></tbody></table>';
    expect(valueDifferences([page('/app/invoices', rows), page('/app/settings', '<h1>Settings</h1><p>Plan: 49.00 SAR</p>')])).toEqual([]);
  });

  it('two lists that disagree, with the item’s own page not tested', () => {
    const diffs = valueDifferences([page('/invoices', row(8, '120.00 SAR')), page('/dashboard', `<p>Latest: <a href="/invoices/8">Invoice 8</a> — 135.00 SAR</p>`)]);
    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toMatchObject({ shows: '120.00 SAR', showsThere: '135.00 SAR', elsewhere: `${O}/dashboard` });
  });

  it('reports one item once, however many pages disagree', () => {
    expect(valueDifferences([page('/invoices', row(8, '120.00 SAR')), page('/dashboard', row(8, '120.00 SAR')), page('/invoices/8', '<p>135.00 SAR</p>')])).toHaveLength(1);
  });

  it('accepts the same amount written differently', () => {
    expect(valueDifferences([page('/invoices', row(8, '1,200.00 SAR')), page('/invoices/8', '<p>1200 ر.س</p>')])).toEqual([]);
    expect(valueDifferences([page('/invoices', row(8, '١٢٠ ر.س')), page('/invoices/8', '<p>120.00 SAR</p>')])).toEqual([]);
  });

  it('accepts a sale: the list’s price is one of the amounts on the item’s own page', () => {
    expect(valueDifferences([page('/shop', '<ul><li><a href="/p/1">Tent</a> <del>700 SAR</del> 640 SAR</li></ul>'), page('/p/1', '<p>640 SAR</p>')])).toEqual([]);
    expect(valueDifferences([page('/shop', '<ul><li><a href="/p/1">Tent</a> 640 SAR</li></ul>'), page('/p/1', '<p><del>700 SAR</del> 640 SAR, with tax 736 SAR</p>')])).toEqual([]);
  });

  it('says nothing when the two pages show no amount in a shared currency', () => {
    expect(valueDifferences([page('/shop', '<ul><li><a href="/p/1">Tent</a> 640 SAR</li></ul>'), page('/p/1', '<p>$170</p>')])).toEqual([]);
    expect(valueDifferences([page('/shop', '<ul><li><a href="/p/1">Tent</a> 640 SAR</li></ul>'), page('/p/1', '<p>A fine tent.</p>')])).toEqual([]);
  });

  it('compares only what one account sees: a price per account is not a bug', () => {
    expect(valueDifferences([page('/invoices', row(8, '120.00 SAR'), 'admin'), page('/invoices/8', '<p>135.00 SAR</p>', 'clerk')])).toEqual([]);
    expect(valueDifferences([page('/invoices', row(8, '120.00 SAR'), 'admin'), page('/invoices/8', '<p>135.00 SAR</p>', 'admin')])[0]).toMatchObject({ role: 'admin' });
  });
});

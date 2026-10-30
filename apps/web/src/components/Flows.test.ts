import { describe, expect, it } from 'vitest';
import type { FlowStep } from '../api.js';
import { stepText } from './Flows.js';

describe('stepText', () => {
  it('reads like the server’s step descriptions (packages/replay describeStep) in English', () => {
    const steps: FlowStep[] = [
      { kind: 'click', target: { role: 'link', name: 'Shop', css: 'a' } },
      { kind: 'fill', target: { role: 'textbox', placeholder: 'Search products', css: 'input' }, value: 'mug' },
      { kind: 'select', target: { role: 'combobox', label: 'Size', css: 'select' }, value: 'l' },
      { kind: 'press', key: 'Enter' },
      { kind: 'expect-text', text: '1 result' },
      { kind: 'expect-url', contains: '/results' },
      { kind: 'goto', url: 'https://s.test/cart' },
    ];
    expect(steps.map(stepText)).toEqual([
      'Click link "Shop"',
      'Type "mug" into field "Search products"',
      'Choose "l" in field "Size"',
      'Press Enter',
      'Check "1 result" is shown',
      'Check the address contains "/results"',
      'Open https://s.test/cart',
    ]);
  });
});

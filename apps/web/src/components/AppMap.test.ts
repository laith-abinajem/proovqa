import { describe, expect, it } from 'vitest';
import { captionLines, pageName, pressedName, stateCaption } from './AppMap.js';

describe('the app map caption', () => {
  it('names what a press clicked, in each form describeStep writes (packages/replay)', () => {
    expect(pressedName('Click button "Notifications"')).toBe('Notifications');
    expect(pressedName('Click menuitem "Team settings"')).toBe('Team settings');
    expect(pressedName('Click element "Avatar"')).toBe('Avatar');
    expect(pressedName('Click field "Search"')).toBe('Search');
    expect(pressedName('Click "More"')).toBe('More');
    expect(pressedName('Click button "Say "hi""')).toBe('Say "hi"');
  });

  it('names nothing for a press it cannot read', () => {
    expect(pressedName('Click div.menu > span')).toBeNull();
    expect(pressedName('Press Escape')).toBeNull();
    expect(pressedName('Type "a" into field "Name"')).toBeNull();
    expect(pressedName('Click button ""')).toBeNull();
    expect(pressedName('')).toBeNull();
  });

  it('shows the page as a short readable path', () => {
    expect(pageName('https://sandbox.shophawk.io/dashboard')).toBe('Dashboard');
    expect(pageName('https://a.io/settings/team-members/')).toBe('Settings / Team members');
    expect(pageName('https://a.io/customers/42/edit?tab=1')).toBe('Customers / 42 / Edit');
    expect(pageName('https://a.io/#/reports')).toBe('Reports');
    expect(pageName('https://a.io/')).toBe('');
    expect(pageName('not an address')).toBe('not an address');
  });

  it('reads the Notifications card as a sentence instead of a breadcrumb', () => {
    const s = { role: 'customer', url: 'https://sandbox.shophawk.io/dashboard', kind: 'dialog' as const, path: ['Click button "Notifications"'] };
    const c = stateCaption(s);
    expect(c).toEqual({ title: 'Notifications', opened: 'Notifications', last: 'Click button "Notifications"', before: [], page: 'Dashboard' });
    expect(captionLines(s, c)).toEqual({ where: 'On Dashboard · after clicking "Notifications"', before: null, as: 'as customer' });
  });

  it('lists the earlier presses by name, and keeps a press it cannot read as it was', () => {
    const s = { role: 'admin', url: 'https://a.io/', kind: 'menu' as const, path: ['Click link "Settings"', 'Click tab "Team"', 'Click div.kebab'] };
    expect(stateCaption(s)).toEqual({ title: 'Click div.kebab', opened: null, last: 'Click div.kebab', before: ['Settings', 'Team'], page: '' });
    expect(captionLines(s)).toEqual({ where: 'On the home page · after: Click div.kebab', before: 'after: Settings › Team', as: 'as admin' });
  });

  it('copes with a card that has no presses or no login', () => {
    const s = { role: '', url: 'https://a.io/inbox', kind: 'panel' as const, path: [] };
    expect(stateCaption(s)).toEqual({ title: '', opened: null, last: '', before: [], page: 'Inbox' });
    expect(captionLines(s)).toEqual({ where: 'On Inbox', before: null, as: null });
  });
});

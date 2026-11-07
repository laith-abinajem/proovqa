import { describe, expect, it } from 'vitest';
import { archives, guardAction, isDestructive, labelRisk, SubmissionCaps, type ActionContext } from './action-guard.js';

const prod: ActionContext = { envType: 'production', permittedForms: ['contact'], denylist: ['danger-zone'] };
const test: ActionContext = { envType: 'test', permittedForms: [], denylist: [] };

describe('guardAction', () => {
  it('allows read-only verbs on production', () => {
    expect(guardAction({ verb: 'navigate', targetLabel: 'Home' }, prod).allow).toBe(true);
    expect(guardAction({ verb: 'hover', targetLabel: 'Menu' }, prod).allow).toBe(true);
  });

  it('blocks destructive actions on production (EN and AR labels)', () => {
    expect(guardAction({ verb: 'click', targetLabel: 'Delete order' }, prod).allow).toBe(false);
    expect(guardAction({ verb: 'click', targetLabel: 'حذف الحساب' }, prod).allow).toBe(false);
    expect(isDestructive('إلغاء الاشتراك')).toBe(true);
  });

  it('allows deleting our own test record on a test environment only', () => {
    expect(guardAction({ verb: 'delete', targetLabel: 'remove', onOwnRecord: true }, test).allow).toBe(true);
    expect(guardAction({ verb: 'delete', targetLabel: 'remove', onOwnRecord: true }, prod).allow).toBe(false);
    expect(guardAction({ verb: 'delete', targetLabel: 'remove', onOwnRecord: false }, test).allow).toBe(false);
  });

  it('blocks a submit on production unless the form is permitted', () => {
    expect(guardAction({ verb: 'submit', targetLabel: 'Place order', formKey: 'orders' }, prod).allow).toBe(false);
    expect(guardAction({ verb: 'submit', targetLabel: 'Send', formKey: 'contact' }, prod).allow).toBe(true);
  });

  it('allows submits freely on a test environment', () => {
    expect(guardAction({ verb: 'submit', targetLabel: 'Place order', formKey: 'orders' }, test).allow).toBe(true);
  });

  it('honours the denylist above everything', () => {
    expect(guardAction({ verb: 'click', targetLabel: 'Enter danger-zone' }, prod).allow).toBe(false);
  });
});

describe('SubmissionCaps', () => {
  it('allows one submission per form then blocks', () => {
    const caps = new SubmissionCaps(1);
    expect(caps.tryConsume('contact')).toBe(true);
    expect(caps.tryConsume('contact')).toBe(false);
    expect(caps.tryConsume('newsletter')).toBe(true); // different form
    expect(caps.used('contact')).toBe(1);
  });
});

describe('archiving', () => {
  it('is a change like deleting; a list of what was archived is not', () => {
    for (const label of ['Archive', 'Archive project', 'أرشفة']) expect(archives(label), label).toBe(true);
    expect(archives('Archived')).toBe(false);
    expect(guardAction({ verb: 'click', targetLabel: 'Archive' }, prod)).toEqual({ allow: false, reason: 'destructive-blocked-on-production' });
    expect(guardAction({ verb: 'click', targetLabel: 'Switch workspace' }, test)).toEqual({ allow: false, reason: 'switches-account' });
  });
});

describe('what pressing a control risks', () => {
  it('names the one risk every caller refuses the same way: archiving only for what is no link', () => {
    expect(labelRisk('Sign out')).toBe('ends-session');
    expect(labelRisk('Delete workspace')).toBe('deletes');
    expect(labelRisk('Archive')).toBe('deletes');
    expect(labelRisk('Archive', 'link')).toBeNull();
    expect(labelRisk('Switch workspace')).toBe('switches-account');
    expect(labelRisk('Add customer')).toBeNull();
  });
});

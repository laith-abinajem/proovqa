import { describe, expect, it } from 'vitest';
import { guardAction, isDestructive, SubmissionCaps, type ActionContext } from './action-guard.js';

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

// The form cases Proov builds and how it judges each outcome — no browser needed.

import type { CaseOutcome, FormField, FoundForm } from '@proov/browser';
import { describe, expect, it } from 'vitest';
import { namesOneRecord, showsMarker } from './cleanup.js';
import { casesFor, freshEntry, judge, markerOf, noTestValue, resourceOf, titleOf, withoutNumber } from './forms.js';

const EMAIL = 'qa-forms@inbox.proovqa.com';

const field = (key: string, type: string, label: string, more: Partial<FormField> = {}): FormField => ({ key, tag: type === 'textarea' ? 'textarea' : 'input', type, name: key, label, required: false, ...more });

const form = (fields: FormField[], more: Partial<FoundForm> = {}): FoundForm => ({ index: 0, signature: 's', kind: 'data', method: 'post', action: '/contact', formless: false, submitLabel: 'Send', hasCaptcha: false, fields, ...more });

const contact = form([
  field('name', 'text', 'Name *', { required: true }),
  field('email', 'email', 'Email', { required: true }),
  field('phone', 'tel', 'Phone'),
  field('message', 'textarea', 'Message', { required: true, maxLength: 500 }),
]);

const outcome = (o: Partial<CaseOutcome>): CaseOutcome => ({ attempted: false, stopped: false, invalid: [], messages: [], scriptErrors: [], navigated: false, notFilled: [], statuses: [], ...o });
const caseNamed = (name: string) => casesFor(contact, EMAIL).find((c) => c.name === name || c.name.startsWith(name))!;

describe('casesFor', () => {
  it("checks a field's pattern with a value the pattern really refuses, and not at all when it refuses none", () => {
    const pattern = (p: string) => casesFor(form([field('code', 'text', 'Code', { required: true, pattern: p })]), EMAIL).find((c) => c.name.startsWith('Code: does not match'));
    expect(pattern('[0-9]{5}')?.values['code']).toBe('!!');
    expect(pattern('[A-Za-z !]+')?.values['code']).toBe('0');
    expect(pattern('.*\\S.*')).toBeUndefined();
    expect(pattern('(unclosed')).toBeUndefined();
  });

  it('tries a form the way a QA engineer would: empty, required only, spaces, wrong values, Arabic, correct', () => {
    const cases = casesFor(contact, EMAIL);
    const names = cases.map((c) => c.name);
    expect(names[0]).toBe('Empty form');
    expect(names.at(-1)).toBe('Complete, correct entry');
    expect(names).toEqual(expect.arrayContaining(['Only the required fields', 'Spaces only in required fields', 'Phone: letters in a phone number', 'Arabic, emoji and quotes']));
    expect(names.some((n) => n.startsWith('Email:'))).toBe(true);
    expect(names.some((n) => n.startsWith('Message: maxLength+1'))).toBe(true);

    // Optional means optional: the phone is left empty.
    expect(caseNamed('Only the required fields').values).toMatchObject({ phone: null, email: EMAIL });
    // Spaces go into free-text fields only — the email format check would hide the answer.
    expect(caseNamed('Spaces only in required fields').values).toMatchObject({ name: '   ', message: '   ', email: EMAIL });
    // The correct entry says what it is, and uses the site's Proov inbox.
    const correct = caseNamed('Complete, correct entry').values;
    expect(correct['email']).toBe(EMAIL);
    expect(String(correct['message'])).toContain('[QA TEST');

    // A wrong-value case changes one field and keeps every other one correct.
    const wrong = cases.filter((c) => c.field);
    expect(wrong.length).toBeGreaterThan(0);
    expect(wrong.length).toBeLessThanOrEqual(8);
    for (const c of wrong) {
      const changed = Object.keys(c.values).filter((k) => c.values[k] !== correct[k]);
      expect(changed, c.name).toEqual([c.field!.key]);
      expect(c).toMatchObject({ expected: 'stopped', probe: true });
    }
  });

  it('a search box gets a word and mixed text; a form with no required field skips the empty and required-only cases', () => {
    const search = form([field('q', 'search', 'Search')], { kind: 'search', method: 'get' });
    expect(casesFor(search, EMAIL).map((c) => c.name)).toEqual(['Search for a word', 'Arabic, emoji and quotes']);
    const names = casesFor(form([field('note', 'text', 'Note'), field('city', 'text', 'City')]), EMAIL).map((c) => c.name);
    expect(names).not.toContain('Empty form');
    expect(names).not.toContain('Only the required fields');
    expect(names).toContain('Complete, correct entry');
  });

  // Found on a real sign-up form whose email, phone and birth-date boxes are plain text boxes.
  const signUp = form([
    field('first_name', 'text', 'First name', { required: true, placeholder: 'Your first name *' }),
    field('dob', 'text', 'Date of birth', { required: true, placeholder: 'YYYY-MM-DD' }),
    field('phone', 'text', 'Phone', { required: true, placeholder: 'Your phone *' }),
    field('email', 'text', 'Email address', { required: true, placeholder: 'Your e-mail *' }),
    field('start', 'text', 'Start', { placeholder: 'DD/MM/YYYY' }),
    field('born', 'date', 'Birthday'),
  ]);

  it('fills a text box that asks for a date in its own format, a birth date in the past', () => {
    const correct = casesFor(signUp, EMAIL).find((c) => c.name === 'Complete, correct entry')!.values;
    expect(correct).toMatchObject({ dob: '1990-04-15', born: '1990-04-15', email: EMAIL, phone: '+12025550123', first_name: 'Proov' });
    expect(String(correct['start'])).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });

  it('keeps Arabic text out of codes: a postcode, a card number, its expiry, a promo code', () => {
    const checkout = form([
      field('name', 'text', 'Name on card', { required: true }),
      field('zip', 'text', 'Postcode', { required: true }),
      field('cc', 'text', 'Credit card number', { required: true }),
      field('exp', 'text', 'Expiration', { required: true }),
      field('promo', 'text', 'Promo code'),
    ]);
    const cases = casesFor(checkout, EMAIL, undefined);
    expect(cases.find((c) => c.name === 'Arabic, emoji and quotes')!.entered).toMatch(/^Name on card: /);
    // A test card's number, a future expiry; no promo code, which only the site can hand out.
    const correct = cases.find((c) => c.name === 'Complete, correct entry')!.values;
    expect(correct).toMatchObject({ zip: '11118', cc: '4242424242424242', promo: null });
    expect(String(correct['exp'])).toMatch(/^\d{2}\/\d{2}$/);
    expect(casesFor(form([field('promo', 'text', 'Promo code')]), EMAIL).map((c) => c.name)).not.toContain('Complete, correct entry');
  });

  it('keeps Arabic text and spaces out of text boxes that ask for an email, a phone or a date', () => {
    const cases = casesFor(signUp, EMAIL);
    const correct = cases.find((c) => c.name === 'Complete, correct entry')!.values;
    const mixed = cases.find((c) => c.name === 'Arabic, emoji and quotes')!;
    expect(mixed.entered).toMatch(/^First name: /);
    expect(mixed.values).toMatchObject({ dob: correct['dob'], phone: correct['phone'], email: EMAIL, start: correct['start'] });
    expect(cases.find((c) => c.name === 'Spaces only in required fields')!.entered).toBe('First name: "   "');
  });
});

describe('uploads', () => {
  it('a field that asks for certain file types gets a plain-text file; one that takes any file does not', () => {
    const images = form([field('name', 'text', 'Name', { required: true }), field('photo', 'file', 'Photo', { accept: 'image/*' })]);
    const c = casesFor(images, EMAIL).find((x) => x.name === 'Photo: a file of the wrong type')!;
    expect(c).toMatchObject({ expected: 'stopped', probe: true, values: { photo: 'wrong-type', name: 'Proov Test' } });
    expect(casesFor(form([field('doc', 'file', 'Doc', { accept: '.pdf,.txt' })]), EMAIL).some((x) => x.name.includes('wrong type'))).toBe(false);
    expect(casesFor(form([field('any', 'file', 'Any')]), EMAIL).some((x) => x.name.includes('wrong type'))).toBe(false);
  });
});

describe('the site\'s own test phone number', () => {
  it('is gone from all a form run reports, however a page wrote it; a picture stays as it is', () => {
    const shot = new Uint8Array([1, 2, 3]);
    const report = { title: 'Typed: "0500000012"', said: ['Call 050 000-0012 now', '(050) 000 0012'], record: { url: 'https://a.test/?phone=0500000012' }, shot, status: 200, none: null };
    const clean = withoutNumber(report, '0500000012');
    expect(JSON.stringify(clean)).not.toMatch(/000.?0012/);
    expect(clean.title).toBe('Typed: "•••"');
    expect(clean.said[0]).toBe('Call ••• now');
    expect(clean.shot).toBe(shot);
    expect(clean.status).toBe(200);
    expect(withoutNumber({ a: 'Order 12' }, '0500000012')).toEqual({ a: 'Order 12' });
    expect(withoutNumber('+966 50 000 0012', '0500000012')).toBe('+966 •••');
    expect(withoutNumber('٠٥٠٠٠٠٠٠١٢', '0500000012')).toBe('•••');
    expect(withoutNumber('Call 0500000012', '+966500000012')).toBe('Call •••');
    // Too short to be sure of: it would mask every S2 in a report.
    expect(withoutNumber('Severity S2, order 12', '0000012')).toBe('Severity S2, order 12');
  });
});

describe('test values', () => {
  it('phone numbers are reserved fictional ones, used whole — never cut, padded or made up', () => {
    const optional = form([field('name', 'text', 'Name', { required: true }), field('phone', 'tel', 'Phone', { maxLength: 8 })]);
    expect(casesFor(optional, EMAIL).find((c) => c.name === 'Complete, correct entry')!.values['phone']).toBeNull();
    expect(caseNamed('Complete, correct entry').values['phone']).toBe('+12025550123');
    const dashes = form([field('phone', 'tel', 'Phone', { required: true, pattern: '[0-9]{3}-[0-9]{3}-[0-9]{4}' })]);
    expect(casesFor(dashes, EMAIL).at(-1)!.values['phone']).toBe('202-555-0123');
  });

  it('a required field no safe value fits: only the empty form is tried, and noTestValue names it', () => {
    const local = form([field('name', 'text', 'Name', { required: true }), field('mobile', 'tel', 'Mobile *', { required: true, pattern: '07[0-9]{8}' })]);
    expect(casesFor(local, EMAIL).map((c) => c.name)).toEqual(['Empty form']);
    expect(noTestValue(local, EMAIL).map((f) => f.key)).toEqual(['mobile']);
    expect(noTestValue(contact, EMAIL)).toEqual([]);
    expect(markerOf({ a: 'Proov Test', b: '0500000000' }, '0500000000')).toEqual(['Proov Test']);
    // The owner's own number fits where no reserved one does, and comes first where both would.
    expect(noTestValue(local, EMAIL, '0790000000')).toEqual([]);
    expect(casesFor(local, EMAIL, '0790000000').at(-1)!.values['mobile']).toBe('0790000000');
    expect(casesFor(form([field('phone', 'tel', 'Phone', { pattern: '[0-9]{3}-[0-9]{3}-[0-9]{4}' })]), EMAIL, '0500000000').at(-1)!.values['phone']).toBe('202-555-0123');
    expect(casesFor(form([field('phone', 'tel', 'Phone')]), EMAIL, '0500000000').at(-1)!.values['phone']).toBe('0500000000');
  });
});

describe('judge', () => {
  const name = 'Form "Send" on /contact';

  it('a server failure is an S2 bug, whatever was entered', () => {
    const j = judge(caseNamed('Complete, correct entry'), outcome({ attempted: true, status: 500 }), contact, name);
    expect(j.result).toBe('bug');
    expect(j.candidate).toMatchObject({ ruleId: 'form-server-error', severity: 'S2' });
  });

  it('a search that went out and was answered is fine with no message: it shows results, it saves nothing', () => {
    const search = form([field('q', 'search', 'Search')], { kind: 'search', method: 'get' });
    const j = judge(casesFor(search, EMAIL)[0]!, outcome({ attempted: true, status: 200 }), search, 'Form "Add shift" on /staff/timesheet');
    expect(j).toMatchObject({ result: 'ok', detail: 'Searched (HTTP 200).' });
    expect(j.candidate).toBeUndefined();
    expect(judge(caseNamed('Complete, correct entry'), outcome({ attempted: true, status: 200 }), contact, name).candidate).toMatchObject({ ruleId: 'form-no-confirmation' });
  });

  it('a wrong entry: stopped with the field marked is right; stopped without a word is a bug', () => {
    const bad = caseNamed('Email:');
    expect(judge(bad, outcome({ invalid: ['email'] }), contact, name)).toMatchObject({ result: 'ok', detail: expect.stringContaining('Email marked as wrong') });
    expect(judge(bad, outcome({}), contact, name).candidate).toMatchObject({ ruleId: 'form-error-not-shown', severity: 'S3' });
  });

  it('a wrong entry the server saves is a bug; spaces only is for review', () => {
    const phone = judge(caseNamed('Phone: letters'), outcome({ attempted: true, status: 200, messages: ['Thanks'] }), contact, name);
    expect(phone.result).toBe('bug');
    expect(phone.candidate).toMatchObject({ ruleId: 'form-invalid-accepted', severity: 'S2' });
    const spaces = judge(caseNamed('Spaces only'), outcome({ attempted: true, status: 200 }), contact, name);
    expect(spaces.result).toBe('review');
    expect(spaces.candidate).toMatchObject({ ruleId: 'form-invalid-accepted', severity: 'S3', needsReview: true });
    // The server refused it and the page says so: right.
    expect(judge(caseNamed('Phone: letters'), outcome({ attempted: true, status: 422, messages: ['Phone is invalid'] }), contact, name).result).toBe('ok');
  });

  it('a wrong entry the page let out, not sent: for review, saying why it was not sent', () => {
    const j = judge(caseNamed('Phone: letters'), outcome({ attempted: true, stopped: true }), contact, name, 'two wrong entries were already sent for this form');
    expect(j).toMatchObject({ result: 'review', detail: expect.stringContaining('two wrong entries were already sent') });
    expect(j.candidate).toMatchObject({ ruleId: 'form-validation-missing', needsReview: true });
  });

  it('a correct entry: the page’s own reason for not sending is shown; an optional field it demands is a bug; a dead button is a bug', () => {
    expect(judge(caseNamed('Complete, correct entry'), outcome({ attempted: true, stopped: true }), contact, name, 'this kind of form is never sent').detail).toBe('Accepted by the page (not sent: this kind of form is never sent).');
    const optional = judge(caseNamed('Only the required fields'), outcome({ invalid: ['phone'] }), contact, name);
    expect(optional.candidate).toMatchObject({ ruleId: 'form-optional-required', title: expect.stringContaining('"Phone"') });
    expect(judge(caseNamed('Complete, correct entry'), outcome({}), contact, name).candidate).toMatchObject({ ruleId: 'form-submit-does-nothing', severity: 'S2' });
    // A press that changed the page (a row or field added) did something: a look, not a bug.
    const grew = judge(caseNamed('Complete, correct entry'), outcome({ changed: true }), contact, name);
    expect(grew).toMatchObject({ result: 'review' });
    expect(grew.candidate).toBeUndefined();
    expect(grew.detail).toMatch(/changed the page but sent nothing/);
  });

  // Found on a shop whose checkout says "Thank you! Your order … has been placed" without a server.
  it('a page that says it is done took the entry: right for a correct one, not stopping a wrong one', () => {
    const done = { messages: ['Thank you! Your order SS21226 has been placed.'] };
    expect(judge(caseNamed('Complete, correct entry'), outcome(done), contact, name)).toMatchObject({ result: 'ok', detail: expect.stringContaining('said it was done') });
    expect(judge(caseNamed('Phone: letters'), outcome(done), contact, name).candidate).toMatchObject({ ruleId: 'form-validation-missing', needsReview: true });
    // A message that also says something is wrong is not "done".
    expect(judge(caseNamed('Complete, correct entry'), outcome({ messages: ['Thanks! The email is invalid'] }), contact, name).candidate).toMatchObject({ ruleId: 'form-valid-refused' });
    expect(judge(caseNamed('Phone: letters'), outcome({ messages: ['Phone must be digits'] }), contact, name).result).toBe('ok');
  });

  it('a script error while sending is a bug, even when the server answered', () => {
    const j = judge(caseNamed('Complete, correct entry'), outcome({ attempted: true, status: 200, scriptErrors: ['TypeError: x is undefined'] }), contact, name);
    expect(j.candidate).toMatchObject({ ruleId: 'form-script-error' });
  });
});

describe('created records', () => {
  it('a record’s own address: the Location header, or the posted collection plus the returned id', () => {
    expect(resourceOf({ method: 'POST', url: 'https://s.test/api/customers', location: '/api/customers/42' })).toBe('https://s.test/api/customers/42');
    expect(resourceOf({ method: 'POST', url: 'https://s.test/api/customers?x=1', id: '42' })).toBe('https://s.test/api/customers/42');
    expect(resourceOf({ method: 'POST', url: 'https://s.test/api/customers/42', id: '42' })).toBeUndefined();
    expect(resourceOf({ method: 'POST', url: 'https://s.test/contact', location: '/contact' })).toBeUndefined();
    expect(resourceOf({ method: 'PUT', url: 'https://s.test/api/me', id: '7' })).toBeUndefined();
  });

  it('a record is recognised by what Proov typed, also when the site escapes it', () => {
    const marker = markerOf({ a: `Proov Test — اختبار 🙂 O'Brien & "Co"`, b: '   ', c: true });
    expect(marker).toEqual(['Proov Test', `Proov Test — اختبار 🙂 O'Brien & "Co"`]);
    expect(showsMarker(JSON.stringify({ name: `Proov Test — اختبار 🙂 O'Brien & "Co"` }), marker.slice(1))).toBe(true);
    expect(showsMarker('<td>Proov Test — اختبار 🙂 O&#39;Brien &amp; &quot;Co&quot;</td>', marker.slice(1))).toBe(true);
    expect(showsMarker('{"id":3,"status":"open"}', marker)).toBe(false);
    expect(markerOf({ a: '   ' })).toEqual([]);
  });

  it('only an address that names one record may be deleted — never a list', () => {
    expect(namesOneRecord('https://s.test/api/customers/42')).toBe(true);
    expect(namesOneRecord('https://s.test/a/3f2504e0-4f89-11d3-9a0c-0305e82c3301')).toBe(true);
    expect(namesOneRecord('https://s.test/api/customers')).toBe(false);
    expect(namesOneRecord('https://s.test/thanks')).toBe(false);
    expect(namesOneRecord('https://s.test/')).toBe(false);
  });
});

describe('freshEntry', () => {
  it('makes each send a new entry within the fields’ own rules', () => {
    const f = form([
      field('name', 'text', 'Name', { pattern: '[A-Za-z ]+' }),
      field('company', 'text', 'Company', { maxLength: 14 }),
      field('mail', 'text', 'Your email'),
      field('email', 'email', 'Email'),
    ]);
    const out = freshEntry({ name: 'Proov Test', company: 'Proov Test Co', mail: 'qa@inbox.proovqa.com', email: 'qa@inbox.proovqa.com' }, f, 'c1x9');
    // Letters only: the digits of the tag become letters.
    expect(out['name']).toBe('Proov Test cbxj');
    // Too long with the tag for 14 characters: cut to fit, or left as it was.
    expect(String(out['company']).length).toBeLessThanOrEqual(14);
    // An address is tagged in whichever field holds it.
    expect([out['mail'], out['email']]).toEqual(['qa+c1x9@inbox.proovqa.com', 'qa+c1x9@inbox.proovqa.com']);
  });
});

describe('a form\'s name in a finding', () => {
  it('is its route, so one form on two records is one issue', () => {
    const f = form([], { submitLabel: 'Save contact' });
    expect(titleOf(f, 'https://x.test/contacts/1/edit')).toBe('Form "Save contact" on /contacts/:id/edit');
    expect(titleOf(f, 'https://x.test/contacts/2/edit')).toBe(titleOf(f, 'https://x.test/contacts/1/edit'));
    expect(titleOf(f, 'https://x.test/contact')).toBe('Form "Save contact" on /contact');
  });
});

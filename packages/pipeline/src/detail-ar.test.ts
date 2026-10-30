// The Arabic details (report/src/detail-ar.ts) read the English the checks write. These run the
// real checks that need no browser, so a reworded detail fails here instead of quietly showing
// English to an Arabic reader.

import { analyzeApi } from '@proov/api-testing';
import type { ApiCall, CaseOutcome, DetectorCandidate, FormField, FoundForm } from '@proov/browser';
import { perfCandidates, vulnerableLibraryCandidates } from '@proov/browser';
import { arabicCaseDetail, arabicCaseName, arabicDetail } from '@proov/report';
import { describe, expect, it } from 'vitest';
import { casesFor, judge } from './forms.js';
import { detailOf } from './report-data.js';
import { speedChanges } from './speed-history.js';

const field = (key: string, type: string, label: string, more: Partial<FormField> = {}): FormField => ({ key, tag: type === 'textarea' ? 'textarea' : 'input', type, name: key, label, required: false, ...more });
const contact: FoundForm = {
  index: 0,
  signature: 's',
  kind: 'data',
  method: 'post',
  action: '/contact',
  formless: false,
  submitLabel: 'Send',
  hasCaptcha: false,
  fields: [field('name', 'text', 'Name *', { required: true }), field('email', 'email', 'Email', { required: true }), field('phone', 'tel', 'Phone'), field('message', 'textarea', 'Message', { required: true })],
};
const outcome = (o: Partial<CaseOutcome>): CaseOutcome => ({ attempted: false, stopped: false, invalid: [], messages: [], scriptErrors: [], navigated: false, notFilled: [], statuses: [], ...o });
const cases = casesFor(contact, 'qa-forms@inbox.proovqa.com');
const named = (name: string) => cases.find((c) => c.name.startsWith(name))!;
const call = (url: string, more: Partial<ApiCall> = {}): ApiCall => ({ method: 'GET', url, status: 200, ms: 120, contentType: 'application/json', bytes: 100, withCookies: false, ...more });

/** Every candidate with a detail has an Arabic one. */
function expectArabic(candidates: Array<Pick<DetectorCandidate, 'ruleId' | 'detail'>>): void {
  const withDetail = candidates.filter((c) => c.detail);
  expect(withDetail.length).toBeGreaterThan(0);
  expect(withDetail.filter((c) => arabicDetail(c.ruleId, c.detail!) === null).map((c) => `${c.ruleId}: ${c.detail}`)).toEqual([]);
}

describe('Arabic details for what the checks write', () => {
  it('form cases: every finding judge() can give', () => {
    const wrong = named('Spaces only');
    const correct = named('Complete, correct entry');
    const said = { messages: ['Thanks — we will reply soon.'] };
    const judged = [
      judge(correct, outcome({ attempted: true, status: 500, ...said }), contact, 'Form "Send" on /contact'),
      judge(wrong, outcome({}), contact, 'Form "Send" on /contact'),
      judge(wrong, outcome({ attempted: true, stopped: true }), contact, 'Form "Send" on /contact'),
      judge(wrong, outcome({ attempted: true, stopped: true }), contact, 'Form "Send" on /contact', 'sending was off — turn on "Submit forms with test data" to check'),
      judge(wrong, outcome({ attempted: true, stopped: true }), contact, 'Form "Send" on /contact', 'this kind of form is never sent'),
      judge(wrong, outcome({ attempted: true, stopped: true }), contact, 'Form "Send" on /contact', 'two wrong entries were already sent for this form'),
      judge(wrong, outcome({ attempted: true, status: 422 }), contact, 'Form "Send" on /contact'),
      judge(wrong, outcome({ attempted: true, status: 200, ...said }), contact, 'Form "Send" on /contact'),
      judge(wrong, outcome({ attempted: true }), contact, 'Form "Send" on /contact'),
      judge(named('Only the required fields'), outcome({ invalid: ['phone'], ...said }), contact, 'Form "Send" on /contact'),
      judge(correct, outcome({ invalid: ['email'], ...said }), contact, 'Form "Send" on /contact'),
      judge(correct, outcome({ messages: ['Please choose a city'] }), contact, 'Form "Send" on /contact'),
      judge(correct, outcome({}), contact, 'Form "Send" on /contact'),
      judge(correct, outcome({ attempted: true, status: 422, ...said }), contact, 'Form "Send" on /contact'),
      judge(correct, outcome({ attempted: true, status: 200 }), contact, 'Form "Send" on /contact'),
      judge(correct, outcome({ attempted: true, scriptErrors: ["TypeError: Cannot read properties of null (reading 'value')"] }), contact, 'Form "Send" on /contact'),
    ];
    const found = judged.flatMap((j) => (j.candidate ? [j.candidate] : []));
    expect(new Set(found.map((c) => c.ruleId))).toEqual(
      new Set(['form-server-error', 'form-error-not-shown', 'form-validation-missing', 'form-invalid-accepted', 'form-optional-required', 'form-valid-refused', 'form-submit-does-nothing', 'form-no-confirmation', 'form-script-error']),
    );
    expectArabic(found);
    // The Forms tab shows every case's own result too: each reads in Arabic.
    expect(judged.filter((j) => arabicCaseDetail(j.detail) === null).map((j) => j.detail)).toEqual([]);
    expect(arabicCaseDetail(`${judged[2]!.detail} (Not repeated on a second try.)`)).toContain('(لم يتكرر في المحاولة الثانية.)');
    expect(cases.filter((c) => !/:/.test(c.name) && arabicCaseName(c.name) === null).map((c) => c.name)).toEqual([]);
  });

  it('page speed and weight, against the lab limits and the site’s own past', () => {
    expectArabic(perfCandidates({ lcp: 7500, cls: 0.437, ttfb: 2300, bytes: 6_400_000, requests: 168 } as Parameters<typeof perfCandidates>[0]));
    expectArabic(perfCandidates({ lcp: 2600, cls: 0.154, ttfb: 100, bytes: 3_200_000, requests: 20 } as Parameters<typeof perfCandidates>[0]));
    const p = (lcp: number, bytes: number) => ({ url: 'https://s.test/a', metrics: { lcp, bytes } });
    expectArabic(speedChanges([p(3200, 2_400_000)], [p(1200, 900_000), p(1400, 950_000), p(5000, 1_000_000)]).map((c) => c.candidate));
  });

  it('libraries with published advisories: a fixed line and an end-of-life line', () => {
    expectArabic(
      vulnerableLibraryCandidates([
        { id: 'jquery', name: 'jQuery', version: '3.4.1', from: 'runtime' },
        { id: 'jquery', name: 'jQuery', version: '2.2.4', from: 'https://cdn.example/jquery/2.2.4/jquery.min.js' },
        { id: 'bootstrap', name: 'Bootstrap', version: '3.3.7', from: 'https://cdn.example/bootstrap/3.3.7/bootstrap.min.js' },
      ]),
    );
  });

  it('API calls the pages made: slow, internals, secrets, credentials, structure changes', () => {
    const prev = analyzeApi([{ page: 'p', call: call('https://s.test/api/p/1', { shape: { id: 'number', price: 'number' } }) }]).endpoints;
    const { findings } = analyzeApi(
      [
        { page: 'p', call: call('https://s.test/api/slow', { ms: 3500 }) },
        { page: 'p', call: call('https://s.test/api/slow', { ms: 3200 }) },
        { page: 'p', call: call('https://s.test/api/boom', { status: 500, stackTrace: 'database error' }) },
        { page: 'p', call: call('https://s.test/api/me', { secretFields: ['password_hash'], withCookies: true }) },
        { page: 'p', call: call('https://s.test/api/feed?token=redacted', { credentialParams: ['token'] }) },
        { page: 'p', call: call('https://s.test/api/p/2', { shape: { id: 'string' } }) },
      ],
      prev,
    );
    expect(findings.map((f) => f.candidate.ruleId).sort()).toEqual(['api-contract-changed', 'api-credential-in-url', 'api-error-details', 'api-secret-fields', 'api-slow']);
    expectArabic(findings.map((f) => f.candidate));
  });
});

describe('detailOf', () => {
  it('the text under the title, for a grouped finding too', () => {
    expect(detailOf('Slow API endpoint: GET /api/x', 'Slow API endpoint: GET /api/x\n1 of 1 call(s) took longer')).toBe('1 of 1 call(s) took longer');
    expect(detailOf('Page has no <h1> (5 pages)', 'Page has no <h1>\nfirst\nsecond')).toBe('first\nsecond');
    expect(detailOf('Page has no <h1> (5 pages)', 'Page has no <h1>')).toBe('');
  });
});

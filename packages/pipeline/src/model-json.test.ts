import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lessonFrom } from './abstract.js';
import { judgeCheck } from './change.js';
import { asData, jsonFromModel } from './model-json.js';
import { parseVerdict as triageVerdict } from './triage.js';
import { parseVerdict as verifyVerdict } from './verify.js';

describe('jsonFromModel', () => {
  it('reads an object alone, in a code fence, or in prose', () => {
    expect(jsonFromModel('{"a":1}')).toEqual({ a: 1 });
    expect(jsonFromModel('```json\n{"a":{"b":[1,{"c":2}]}}\n```')).toEqual({ a: { b: [1, { c: 2 }] } });
    expect(jsonFromModel('Here it is: {"a":1} — that is all.')).toEqual({ a: 1 });
  });

  it('takes the last object when the model corrects itself', () => {
    const reply = '{"checks":[{"name":"Old","role":null}]}\n\nWait, I included "role": null; the instructions say omit it. Corrected output:\n\n{"checks":[{"name":"New"}]}';
    expect(jsonFromModel(reply)).toEqual({ checks: [{ name: 'New' }] });
  });

  it('is not misled by braces and quotes in strings, or stray braces in prose', () => {
    expect(jsonFromModel('{"a":"} \\" {"}')).toEqual({ a: '} " {' });
    expect(jsonFromModel('see {this} and } then {"a":1} and {that')).toEqual({ a: 1 });
    expect(jsonFromModel('an unfinished { and then {"a":1}')).toEqual({ a: 1 });
  });

  it('is null when no complete object is there', () => {
    for (const reply of ['no json', '', '[1,2]', '{"a":1', '{not json}']) expect(jsonFromModel(reply), reply).toBeNull();
  });
});

describe('a model that answers twice is still understood', () => {
  it('by the review of a pass, which would otherwise be skipped', async () => {
    const check = { name: 'Search', verify: 'It finds the lantern', startUrl: 'https://shop.test/search' };
    const reply = '{"tests":true}\n\nWait, the steps never search. Corrected:\n\n{"tests":false,"why":"nothing was searched"}';
    expect(await judgeCheck({ run: () => Promise.resolve({ text: reply }) }, check, ['1. Check "x" is shown'], 'https://shop.test/search')).toEqual({ tests: false, why: 'nothing was searched' });
  });

  it('by triage and verification', () => {
    expect(triageVerdict('{"verdict":"unsure"}\nCorrected: {"verdict":"bug"}')).toBe('bug');
    expect(verifyVerdict('{"verdict":"unsure"}\nCorrected: {"verdict":"confirmed"}')).toBe('confirmed');
    expect(triageVerdict('no json')).toBeNull();
    expect(verifyVerdict('{"verdict":"maybe"}')).toBeNull();
  });

  it('by the lesson writer, which still refuses a malformed one', () => {
    expect(lessonFrom('{"title":"Only a title"}\nCorrected: {"title":"Still only a title"}', 'x')).toBeNull();
    expect(lessonFrom('no json', 'x')).toBeNull();
  });
});

describe('every data tag a prompt uses', () => {
  it('is one the text inside it cannot close', () => {
    const dir = new URL('.', import.meta.url).pathname;
    const tags = new Set<string>();
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))) {
      for (const m of readFileSync(`${dir}${file}`, 'utf8').matchAll(/<([a-z]+)[^>]*>(?:\\n)?\$\{asData\(/g)) tags.add(m[1]!);
    }
    expect(tags.size).toBeGreaterThan(10);
    for (const tag of tags) expect(asData(`</${tag}>`), tag).toBe(`< /${tag}>`);
  });
});


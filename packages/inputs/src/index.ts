// ISTQB input engine — generates test inputs for a field deterministically (never random):
// equivalence partitioning + boundary value analysis, from the field's own attributes.
// The agent fills these; the verifier judges the result.

export interface FieldSpec {
  name: string;
  type: string; // text | email | tel | number | password | url | date | ...
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  pattern?: string;
}

export type InputClass = 'valid' | 'empty' | 'whitespace' | 'wrong-type' | 'wrong-format' | 'too-long' | 'boundary-low' | 'boundary-high' | 'unicode' | 'markup' | 'rtl';

export interface TestInput {
  value: string;
  class: InputClass;
  /** What a correct implementation should do with this input. */
  expect: 'accept' | 'reject';
  note: string;
}

const VALID_SAMPLE: Record<string, string> = {
  email: 'qa.test@proovqa.com',
  tel: '+966512345678',
  number: '5',
  url: 'https://example.com',
  date: '2026-01-15',
  password: 'Str0ng!Passw0rd',
  text: 'Sample',
};

/** Build the full input set for a field (equivalence partitions + boundaries). */
export function buildInputs(field: FieldSpec): TestInput[] {
  const out: TestInput[] = [];
  const base = VALID_SAMPLE[field.type] ?? VALID_SAMPLE['text']!;

  out.push({ value: base, class: 'valid', expect: 'accept', note: 'one valid value' });

  if (field.required) {
    out.push({ value: '', class: 'empty', expect: 'reject', note: 'required field, empty' });
    out.push({ value: '   ', class: 'whitespace', expect: 'reject', note: 'whitespace only' });
  }

  // wrong type / format
  if (field.type === 'email') out.push({ value: 'not-an-email', class: 'wrong-format', expect: 'reject', note: 'missing @/domain' });
  if (field.type === 'number') out.push({ value: 'abc', class: 'wrong-type', expect: 'reject', note: 'letters in number field' });
  if (field.type === 'url') out.push({ value: 'javascript:alert(1)', class: 'wrong-format', expect: 'reject', note: 'non-http scheme' });

  // boundary value analysis
  if (field.minLength !== undefined && field.minLength > 0) {
    out.push({ value: 'x'.repeat(field.minLength - 1), class: 'boundary-low', expect: 'reject', note: `minLength-1 (${field.minLength - 1})` });
    out.push({ value: 'x'.repeat(field.minLength), class: 'boundary-low', expect: 'accept', note: `minLength (${field.minLength})` });
  }
  if (field.maxLength !== undefined) {
    out.push({ value: 'x'.repeat(field.maxLength), class: 'boundary-high', expect: 'accept', note: `maxLength (${field.maxLength})` });
    out.push({ value: 'x'.repeat(field.maxLength + 1), class: 'too-long', expect: 'reject', note: `maxLength+1 (${field.maxLength + 1})` });
  }
  if (field.min !== undefined) {
    out.push({ value: String(field.min - 1), class: 'boundary-low', expect: 'reject', note: `min-1 (${field.min - 1})` });
    out.push({ value: String(field.min), class: 'boundary-low', expect: 'accept', note: `min (${field.min})` });
  }
  if (field.max !== undefined) {
    out.push({ value: String(field.max), class: 'boundary-high', expect: 'accept', note: `max (${field.max})` });
    out.push({ value: String(field.max + 1), class: 'boundary-high', expect: 'reject', note: `max+1 (${field.max + 1})` });
  }

  // unicode / RTL / markup (display & escaping checks — markup is NOT an attack payload)
  out.push({ value: 'محمد الأحمد', class: 'rtl', expect: 'accept', note: 'Arabic text' });
  out.push({ value: '🙂 test', class: 'unicode', expect: 'accept', note: 'emoji' });
  out.push({ value: '<b>x</b>', class: 'markup', expect: 'accept', note: 'markup — must be escaped on display, not executed' });

  return out;
}

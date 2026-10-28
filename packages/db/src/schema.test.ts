import { CATEGORIES, ORACLES, SEVERITIES, VERDICTS } from '@proov/core';
import { describe, expect, it } from 'vitest';
import { category, oracle, severity, verdict } from './schema.js';

// Guard: the DB enums must carry exactly the same values as the core domain enums,
// so the database and the domain model can never drift apart.
describe('db enums match @proov/core', () => {
  it('severity', () => expect(severity.enumValues).toEqual([...SEVERITIES]));
  it('category', () => expect(category.enumValues).toEqual([...CATEGORIES]));
  it('oracle', () => expect(oracle.enumValues).toEqual([...ORACLES]));
  it('verdict', () => expect(verdict.enumValues).toEqual([...VERDICTS]));
});

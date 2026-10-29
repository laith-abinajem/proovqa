import { describe, expect, it } from 'vitest';
import { grade, overallScore } from './score.js';

describe('score', () => {
  it('weights areas and skips untested ones', () => {
    expect(overallScore({ Functional: 100, SEO: 40, Accessibility: null })).toBe(85); // (300+40)/4
    expect(overallScore({ 'Arabic / RTL': null })).toBeNull();
    expect(overallScore(null)).toBeNull();
  });
  it('letter grades', () => {
    expect(grade(98)).toBe('A+');
    expect(grade(81)).toBe('B-');
    expect(grade(87)).toBe('B+');
    expect(grade(59)).toBe('F');
    expect(grade(null)).toBeNull();
  });
});

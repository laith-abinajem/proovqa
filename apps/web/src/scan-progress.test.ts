import { describe, expect, it } from 'vitest';
import { pictureIsLive, quietness, stepIndex, stepName } from './scan-progress.js';

describe('where a running scan is', () => {
  it('every stage the scanner saves has a step, so the row of steps never goes blank', () => {
    expect(['gatekeeper', 'crawl', 'site', 'login', 'plan', 'browser', 'light', 'steps', 'api', 'verify', 'store'].map(stepIndex)).toEqual([0, 1, 2, 2, 2, 3, 3, 4, 4, 5, 6]);
    expect(stepIndex(undefined)).toBe(-1);
    expect(stepIndex('queued')).toBe(-1);
  });

  it('a finished stage leaves every step done', () => {
    expect(stepIndex('done')).toBe(7);
  });
});

describe('whether it is working', () => {
  const NOW = Date.parse('2026-11-07T10:00:00Z');
  const ago = (ms: number) => new Date(NOW - ms).toISOString();

  it('tells working from slow from stuck by the last thing that happened', () => {
    expect(quietness(ago(5_000), NOW)).toBe('moving');
    expect(quietness(ago(60_000), NOW)).toBe('slow');
    expect(quietness(ago(5 * 60_000), NOW)).toBe('slow');
    expect(quietness(ago(6 * 60_000), NOW)).toBe('stuck');
  });

  it('says nothing against a scan that has not said anything yet', () => {
    expect(quietness(undefined, NOW)).toBe('moving');
  });

  it('a picture is live only while it is fresh', () => {
    expect(pictureIsLive(ago(10_000), NOW)).toBe(true);
    expect(pictureIsLive(ago(30_000), NOW)).toBe(false);
    expect(pictureIsLive(undefined, NOW)).toBe(false);
  });
});

describe('a check by name', () => {
  it('comes from the same list as the scanner, in both languages', () => {
    expect(stepName('forms', 'en')).toBe('Forms');
    expect(stepName('forms', 'ar')).toBe('النماذج');
  });
});

import { describe, expect, it } from 'vitest';
import { clampIndex, isTall, keyAction, moveIndex } from './ShotViewer.js';

describe('the picture viewer', () => {
  it('keeps the picture inside the set, whatever it was opened at', () => {
    expect(clampIndex(2, 45)).toBe(2);
    expect(clampIndex(-3, 45)).toBe(0);
    expect(clampIndex(99, 45)).toBe(44);
    expect(clampIndex(Number.NaN, 45)).toBe(0);
    expect(clampIndex(3, 0)).toBe(0);
  });

  it('steps one picture back or forward and stops at the ends rather than going round', () => {
    expect(moveIndex(2, 45, 1)).toBe(3);
    expect(moveIndex(2, 45, -1)).toBe(1);
    expect(moveIndex(0, 45, -1)).toBe(0);
    expect(moveIndex(44, 45, 1)).toBe(44);
    expect(moveIndex(0, 1, 1)).toBe(0);
  });

  it('reads ← and → in the page’s direction, and Esc closes', () => {
    expect(keyAction({ key: 'ArrowLeft' }, false)).toBe('prev');
    expect(keyAction({ key: 'ArrowRight' }, false)).toBe('next');
    expect(keyAction({ key: 'ArrowLeft' }, true)).toBe('next');
    expect(keyAction({ key: 'ArrowRight' }, true)).toBe('prev');
    expect(keyAction({ key: 'Escape' }, false)).toBe('close');
    expect(keyAction({ key: 'Escape' }, true)).toBe('close');
  });

  it('leaves other keys, and arrows held with Alt, Ctrl or Cmd, to the browser', () => {
    expect(keyAction({ key: 'Enter' }, false)).toBeNull();
    expect(keyAction({ key: 'ArrowUp' }, false)).toBeNull();
    expect(keyAction({ key: 'ArrowLeft', altKey: true }, false)).toBeNull();
    expect(keyAction({ key: 'ArrowRight', ctrlKey: true }, true)).toBeNull();
    expect(keyAction({ key: 'Escape', metaKey: true }, false)).toBeNull();
  });

  it('scrolls a whole-page screenshot instead of shrinking it, and fits an ordinary one', () => {
    expect(isTall(1280, 8000)).toBe(true);
    expect(isTall(1280, 800)).toBe(false);
    expect(isTall(390, 844)).toBe(false);
    expect(isTall(0, 800)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { seededRng } from './seededRng';

describe('seededRng', () => {
  it('одно зерно — одна последовательность в [0, 1); разные зёрна — разные', () => {
    const a = seededRng(42);
    const b = seededRng(42);
    const c = seededRng(43);
    const seqA = Array.from({ length: 8 }, () => a());
    const seqB = Array.from({ length: 8 }, () => b());
    const seqC = Array.from({ length: 8 }, () => c());
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('нулевое и дробное зерно не ломают генератор', () => {
    expect(seededRng(0)()).toBeGreaterThanOrEqual(0);
    expect(seededRng(1.7)()).toBe(seededRng(1)());
  });
});

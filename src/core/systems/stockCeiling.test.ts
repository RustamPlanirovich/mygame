/** Лимит склада не отбирает лежащее, но и копить сверх себя не даёт (аудит 12.2026, п. 122). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { stockCeiling } from './stockCeiling';

const add = (held: number, gain: number, max: number) =>
  D(held).add(gain).min(stockCeiling(D(held), D(max))).toNumber();

describe('stockCeiling', () => {
  it('в пределах лимита прибавка упирается в лимит', () => {
    expect(add(90, 5, 100)).toBe(95);
    expect(add(90, 50, 100)).toBe(100);
    expect(add(100, 50, 100)).toBe(100);
  });

  it('излишек остаётся, но не растёт', () => {
    expect(add(500, 50, 100)).toBe(500);
    expect(add(500, 0, 100)).toBe(500);
  });

  it('после траты потолок опускается вместе с запасом', () => {
    expect(add(500 - 200, 50, 100)).toBe(300);
    expect(add(500 - 450, 80, 100)).toBe(100);
  });
});

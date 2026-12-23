/** Дневной лимит покупки акций (аудит 12.2026, п. 129). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { stockBuyAllowance } from './stockBuyLimit';

const DAY = 24 * 60 * 60 * 1000;
const base = { percent: 20, floor: 5000, timeMs: 100 * DAY + 5 };

describe('дневной лимит', () => {
  it('доля чистой стоимости за вычетом уже купленного', () => {
    const { limit, left } = stockBuyAllowance({ ...base, netWorth: D(1e6), state: { day: 100, bought: '150000' } });
    expect(limit.toNumber()).toBe(200_000);
    expect(left.toNumber()).toBe(50_000);
  });

  it('на новые сутки счётчик обнуляется', () => {
    const { left, state } = stockBuyAllowance({ ...base, netWorth: D(1e6), state: { day: 99, bought: '200000' } });
    expect(left.toNumber()).toBe(200_000);
    expect(state).toEqual({ day: 100, bought: '0' });
  });

  it('у новичка и у должника лимит не ниже минимума, а остаток не бывает отрицательным', () => {
    expect(stockBuyAllowance({ ...base, netWorth: D(-1e6), state: { day: 0, bought: '0' } }).left.toNumber()).toBe(5000);
    expect(stockBuyAllowance({ ...base, netWorth: D(0), state: { day: 100, bought: '9000' } }).left.toNumber()).toBe(0);
  });
});

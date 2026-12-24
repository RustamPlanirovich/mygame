import { describe, expect, it } from 'vitest';
import { traderRefreshLine } from './traderRefresh';

const deal = { id: 'd', gives: 'ice', givesAmount: 1, wants: 'ore', wantsAmount: 1 } as const;

describe('срок новых предложений торговца (bigplan 71)', () => {
  it('называет срок и при пустом списке, и при оставшихся сделках', () => {
    const line = 'Новые предложения и спрос — через 12м 05с.';
    expect(traderRefreshLine({ firstDealDone: true, refreshAt: 725_000, deals: [] }, 0)).toBe(line);
    expect(traderRefreshLine({ firstDealDone: true, refreshAt: 725_000, deals: [deal] }, 0)).toBe(line);
  });

  it('прошедший срок и обучающую сделку временем не торопит', () => {
    expect(traderRefreshLine({ firstDealDone: true, refreshAt: 5, deals: [] }, 10)).toBe('Загляните позже.');
    expect(traderRefreshLine({ firstDealDone: false, refreshAt: 725_000, deals: [deal] }, 0)).toBeNull();
  });
});

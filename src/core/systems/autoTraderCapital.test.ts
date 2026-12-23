/** Автотрейдер считает прибыль по сделкам, а не по движению счёта (аудит 12.2026, п. 133). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { planUnfreeze, recordClosedTrade } from './autoTraderCapital';

const stats = { tradingCapital: '1000', frozenProfit: '0', accumulatedLoss: '0', totalProfitLoss: '0', totalSavedToSavings: '0' };

describe('результат сделки', () => {
  it('прибыль: десятая часть — в капитал, остальное копится на вклад', () => {
    expect(recordClosedTrade(stats, D(500))).toMatchObject({
      tradingCapital: '1050', frozenProfit: '450', accumulatedLoss: '0', totalProfitLoss: '500',
    });
  });

  it('убыток уменьшает итог и ничего не морозит', () => {
    const after = recordClosedTrade(recordClosedTrade(stats, D(500)), D(-200));
    expect(after).toMatchObject({ frozenProfit: '450', accumulatedLoss: '200', totalProfitLoss: '300' });
  });
});

describe('перевод на вклад', () => {
  it('рано, пока не заработано три капитала', () => {
    expect(planUnfreeze({ ...stats, frozenProfit: '2999' })).toBeNull();
    expect(planUnfreeze(stats)).toBeNull();
  });

  it('сначала восстанавливается потерянное, остаток уходит на вклад', () => {
    const plan = planUnfreeze({ ...stats, frozenProfit: '3000', accumulatedLoss: '400' })!;
    expect(plan.toSavings.toNumber()).toBe(2600);
    expect(plan.next).toMatchObject({
      tradingCapital: '1400', frozenProfit: '0', accumulatedLoss: '0', totalSavedToSavings: '2600',
    });
  });

  it('потеряно больше заработанного — на вклад не идёт ничего, и капитал не раздувается', () => {
    const plan = planUnfreeze({ ...stats, frozenProfit: '3000', accumulatedLoss: '5000' })!;
    expect(plan.toSavings.toNumber()).toBe(0);
    expect(plan.next.tradingCapital).toBe('4000');
  });
});

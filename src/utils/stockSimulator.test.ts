/** Стоимость пая не зависит от того, как часто её пересчитывают (аудит 12.2026, п. 26). */
import { describe, expect, it } from 'vitest';
import { createAllStocks } from '../core/constants/stocks';
import { createAllFunds } from '../core/constants/funds';
import type { Stock } from '../core/gameTypes.finance';
import { D } from '../core/math/format';
import { fundNavAt, updateAllFundNavs } from './stockSimulator';

const NOW = Date.UTC(2027, 0, 10);
const priced = (ratio: number): Stock[] =>
  createAllStocks().map((s) => ({ ...s, currentPrice: D(s.basePrice).mul(ratio).toString() }));

describe('стоимость пая', () => {
  it('тысяча пересчётов подряд дают то же, что один', () => {
    const stocks = priced(1.05);
    const once = updateAllFundNavs(createAllFunds(), stocks, NOW);
    let many = createAllFunds();
    for (let i = 0; i < 1000; i++) many = updateAllFundNavs(many, stocks, NOW);
    expect(many.map((f) => f.navPerShare)).toEqual(once.map((f) => f.navPerShare));
    // Бумаги на 5% дороже базы — пай на 0.5%, а не в 36 раз.
    for (const fund of once) expect(Number(fund.navPerShare)).toBeCloseTo(100.5, 1);
  });

  it('если пай не изменился, возвращается тот же массив: стор не будит панели', () => {
    const stocks = priced(1);
    const funds = updateAllFundNavs(createAllFunds(), stocks, NOW);
    expect(updateAllFundNavs(funds, stocks, NOW)).toBe(funds);
  });

  it('пай зависит только от цен бумаг: доход фонд платит выплатами, а не ростом пая (bigplan 72)', () => {
    for (const fund of createAllFunds()) {
      expect(fundNavAt(fund, priced(1)).toNumber()).toBe(100);
      expect(fundNavAt(fund, priced(1.1)).toNumber()).toBeCloseTo(101, 9);
      expect(fundNavAt(fund, priced(0.9)).toNumber()).toBeCloseTo(99, 9);
    }
  });
});

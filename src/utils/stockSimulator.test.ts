/** Стоимость пая не зависит от того, как часто её пересчитывают (аудит 12.2026, п. 26). */
import { describe, expect, it } from 'vitest';
import { createAllStocks } from '../core/constants/stocks';
import { createAllFunds, FUND_EPOCH_MS } from '../core/constants/funds';
import type { Stock } from '../core/gameTypes.finance';
import { D } from '../core/math/format';
import { fundNavAt, updateAllFundNavs } from './stockSimulator';

const YEAR = 365 * 24 * 60 * 60 * 1000;
const priced = (ratio: number): Stock[] =>
  createAllStocks().map((s) => ({ ...s, currentPrice: D(s.basePrice).mul(ratio).toString() }));

describe('стоимость пая', () => {
  it('тысяча пересчётов подряд дают то же, что один', () => {
    const stocks = priced(1.05);
    const once = updateAllFundNavs(createAllFunds(), stocks, FUND_EPOCH_MS);
    let many = createAllFunds();
    for (let i = 0; i < 1000; i++) many = updateAllFundNavs(many, stocks, FUND_EPOCH_MS);
    expect(many.map((f) => f.navPerShare)).toEqual(once.map((f) => f.navPerShare));
    // Бумаги на 5% дороже базы — пай на 0.5%, а не в 36 раз.
    for (const fund of once) expect(Number(fund.navPerShare)).toBeCloseTo(100.5, 1);
  });

  it('если пай не изменился, возвращается тот же массив: стор не будит панели', () => {
    const stocks = priced(1);
    const funds = updateAllFundNavs(createAllFunds(), stocks, FUND_EPOCH_MS + YEAR);
    expect(updateAllFundNavs(funds, stocks, FUND_EPOCH_MS + YEAR)).toBe(funds);
  });

  it('за год пай прибавляет ровно «доходность минус комиссия» с карточки', () => {
    const stocks = priced(1);
    for (const fund of createAllFunds()) {
      const growth = fundNavAt(fund, stocks, FUND_EPOCH_MS + YEAR).div(fundNavAt(fund, stocks, FUND_EPOCH_MS));
      expect(growth.toNumber()).toBeCloseTo(1 + fund.annualReturn - fund.managementFee, 9);
    }
  });
});

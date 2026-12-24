/** График общей биржи кончается той же ценой, что стоит в списке под ним (bigplan 73). */
import { describe, expect, it } from 'vitest';
// @ts-expect-error — серверный модуль без типов: сверяем именно с ним, иначе график и список снова разойдутся.
import { describeMarketPrice } from '../../../../server/market-prices.js';
import { priceSeries } from './priceSeries';

const point = (t: number, price: number, synthetic: boolean) => ({ t, price, volume: 0, synthetic });

describe('точки графика цены', () => {
  it('после сделки котировки линию не двигают, до неё — рисуются', () => {
    const series = priceSeries([point(1, 12, true), point(2, 16.6, false), point(3, 14, true), point(4, 13.2, true)]);
    expect(series.map((p) => p.price)).toEqual([12, 16.6, 16.6, 16.6]);
    expect(series.map((p) => p.source)).toEqual(['quote', 'deal', 'lastDeal', 'lastDeal']);
    const listed = describeMarketPrice({ resource: 'steel', reference_price: 15, sim_price: 13.2, last_real: 16.6 });
    expect(series.at(-1)!.price).toBe(Number(listed.lastPrice));
  });

  it('сделок не было — график и список идут по котировке', () => {
    const series = priceSeries([point(1, 12, true), point(2, 13.2, true)]);
    const listed = describeMarketPrice({ resource: 'steel', reference_price: 15, sim_price: 13.2, last_real: null });
    expect(series.at(-1)).toEqual({ t: 2, price: Number(listed.lastPrice), source: 'quote' });
  });
});

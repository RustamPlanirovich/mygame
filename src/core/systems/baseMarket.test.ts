/**
 * Рынок базы не кормит скупщика (bigplan 72).
 *
 * Стратегия — «покупаю на дне, продаю на пике»: событие и цены видны, решение принимают раз в
 * 30 секунд. Пороги подбираем лучшие из возможных задним числом: живой игрок заработает меньше.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PolicyId, TradeResourceType, UpgradeId } from '../gameTypes';
import { FUND_DEFINITIONS } from '../constants/funds';
import { BASIC_GOODS, MARKET_RESOURCES } from '../constants/market';
import { POLICIES } from '../constants/policies';
import { INITIAL_RESOURCES } from '../constants/initialState';
import { D } from '../math/format';
import { seededRng } from '../math/seededRng';
import { setTuningOverrides } from '../tuning/tuning';
import { MARKET_EVENTS, MARKET_UPDATE_SECONDS, baseMarketPricesSnapshot, rollEvent, updateMarketPrices } from './baseMarket';
import { buyMultiplier, buyUnitPrice, marketQuote, sellUnitPrice, tradeTermsOf, type TradeTerms } from './marketPrice';

const NO_LEVELS = {} as Record<UpgradeId, number>;
const PLAIN = tradeTermsOf([], NO_LEVELS);
/** Все торговые бонусы сразу: самый выгодный скупщику набор. */
const allBonuses = () => tradeTermsOf(Object.keys(POLICIES) as PolicyId[], { trade_margin: 10 } as Record<UpgradeId, number>);

const UPDATES = 6_000;
const HOURS = (UPDATES * MARKET_UPDATE_SECONDS.get()) / 3600;

/** Котировки товаров по ходу партии, в долях базовой цены. */
function quotes(seed: number, goods: readonly TradeResourceType[] = BASIC_GOODS): number[][] {
  vi.spyOn(Math, 'random').mockImplementation(seededRng(seed));
  const base = baseMarketPricesSnapshot();
  let prices = baseMarketPricesSnapshot();
  const series: number[][] = goods.map(() => []);
  for (let i = 0; i < UPDATES; i++) {
    const event = rollEvent();
    prices = updateMarketPrices(prices);
    goods.forEach((r, k) => series[k].push(marketQuote(prices[r], event.multiplier).div(base[r]).toNumber()));
  }
  vi.restoreAllMocks();
  return series;
}

/** Цена полного склада новой игры по базовым ценам. */
const stockValues = (goods: readonly TradeResourceType[] = BASIC_GOODS): number[] => {
  const base = baseMarketPricesSnapshot();
  return goods.map((r) => base[r].mul(INITIAL_RESOURCES[r].max).toNumber());
};
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Доход лучшей пары порогов, ₡ в час: каждый товар скупают на весь склад. */
function bestCycleIncome(series: number[][], terms: TradeTerms, goods: readonly TradeResourceType[] = BASIC_GOODS): number {
  const values = stockValues(goods);
  // Порог вне размаха котировок не срабатывает ни разу: такие пары не считаем, ответ от этого не меняется.
  const min = Math.min(...series.map((line) => line.reduce((a, b) => Math.min(a, b))));
  const max = Math.max(...series.map((line) => line.reduce((a, b) => Math.max(a, b))));
  let best = 0;
  for (let low = 0.5; low <= 1.1; low += 0.05) {
    if (low < min) continue;
    for (let high = 1; high <= 2 && high <= max; high += 0.05) {
      let profit = 0;
      series.forEach((line, k) => {
        const buy = buyMultiplier(terms, goods[k]);
        let paid = 0;
        for (const quote of line) {
          if (!paid && quote <= low) paid = quote * buy;
          else if (paid && quote >= high) {
            profit += (quote * terms.sell - paid) * values[k];
            paid = 0;
          }
        }
      });
      best = Math.max(best, profit);
    }
  }
  return best / HOURS;
}

/** Столько зарабатывала база второй главы в прохождении, ₡ в час (23 ₡/с). */
const CHAPTER_TWO_INCOME = 23 * 3600;

afterEach(() => {
  setTuningOverrides({});
  vi.restoreAllMocks();
});

describe('события рынка', () => {
  it('купить на самом дешёвом и продать на самом дорогом — убыток при любых бонусах', () => {
    const multipliers = MARKET_EVENTS.map((e) => e.multiplier);
    const cheap = marketQuote(D(100), Math.min(...multipliers));
    const dear = marketQuote(D(100), Math.max(...multipliers));
    for (const terms of [PLAIN, allBonuses()]) {
      expect(sellUnitPrice(dear, terms).lt(buyUnitPrice(cheap, terms, 'ore')), JSON.stringify(terms)).toBe(true);
    }
  });

  it('остаются заметными: в дефицит своё продаётся дороже хотя бы на 15%', () => {
    expect(Math.max(...MARKET_EVENTS.map((e) => e.multiplier))).toBeGreaterThanOrEqual(1.15);
  });
});

describe('«покупаю на дне, продаю на пике»', () => {
  it('приносит не больше двух процентов дохода базы второй главы', () => {
    expect(bestCycleIncome(quotes(72), PLAIN) / CHAPTER_TWO_INCOME).toBeLessThan(0.02);
  });

  // «Торговля» продаёт полсотни товаров, и скупщик кладёт деньги сразу во все (bigplan 73).
  it('на всех товарах рынка доходность ниже самого скромного фонда', () => {
    const series = quotes(72, MARKET_RESOURCES);
    const stock = sum(stockValues(MARKET_RESOURCES));
    const worstFund = Math.min(...FUND_DEFINITIONS.map((f) => f.hourlyIncome));
    expect(bestCycleIncome(series, PLAIN, MARKET_RESOURCES) / stock).toBeLessThan(worstFund / 10);

    // Без доплаты за изделия рынок обгонял лучший фонд — проверка это видит.
    setTuningOverrides({ 'market.goods_markup': 0 });
    const bestFund = Math.max(...FUND_DEFINITIONS.map((f) => f.hourlyIncome));
    expect(bestCycleIncome(series, PLAIN, MARKET_RESOURCES) / stock).toBeGreaterThan(bestFund);
  });

  it('торговые бонусы круг не раздувают: доля от выручки та же, что без них', () => {
    const series = quotes(72);
    const terms = allBonuses();
    expect(bestCycleIncome(series, terms) / terms.sell).toBeLessThanOrEqual(bestCycleIncome(series, PLAIN) * 1.001);
  });

  it('проверка видит прежний рынок: на нём перепродажа кормила лучше базы', () => {
    setTuningOverrides({
      'market.volatility': 0.05,
      'market.min_spread': 0.05,
      'market.event.war.multiplier': 1.5,
      'market.event.deficit.multiplier': 1.8,
      'market.event.surplus.multiplier': 0.7,
      'market.event.boom.multiplier': 1.2,
      'market.event.crisis.multiplier': 0.5,
    });
    expect(bestCycleIncome(quotes(72), PLAIN) / CHAPTER_TWO_INCOME).toBeGreaterThan(1);
  });
});

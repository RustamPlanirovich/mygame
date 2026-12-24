/**
 * Рынок базы не кормит скупщика (bigplan 72).
 *
 * Стратегия — «покупаю на дне, продаю на пике»: событие и цены видны, решение принимают раз в
 * 30 секунд. Пороги подбираем лучшие из возможных задним числом: живой игрок заработает меньше.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PolicyId, UpgradeId } from '../gameTypes';
import { POLICIES } from '../constants/policies';
import { INITIAL_RESOURCES } from '../constants/initialState';
import { D } from '../math/format';
import { seededRng } from '../math/seededRng';
import { setTuningOverrides } from '../tuning/tuning';
import { MARKET_EVENTS, MARKET_UPDATE_SECONDS, baseMarketPricesSnapshot, rollEvent, updateMarketPrices } from './baseMarket';
import { SPOT_RESOURCES } from './marketHistory';
import { buyUnitPrice, marketQuote, sellUnitPrice, tradeTermsOf } from './marketPrice';

const NO_LEVELS = {} as Record<UpgradeId, number>;
const PLAIN = tradeTermsOf([], NO_LEVELS);
/** Все торговые бонусы сразу: самый выгодный скупщику набор. */
const allBonuses = () => tradeTermsOf(Object.keys(POLICIES) as PolicyId[], { trade_margin: 10 } as Record<UpgradeId, number>);

const UPDATES = 6_000;
const HOURS = (UPDATES * MARKET_UPDATE_SECONDS.get()) / 3600;

/** Котировки ресурсов «Спота» по ходу партии, в долях базовой цены. */
function quotes(seed: number): number[][] {
  vi.spyOn(Math, 'random').mockImplementation(seededRng(seed));
  const base = baseMarketPricesSnapshot();
  let prices = baseMarketPricesSnapshot();
  const series: number[][] = SPOT_RESOURCES.map(() => []);
  for (let i = 0; i < UPDATES; i++) {
    const event = rollEvent();
    prices = updateMarketPrices(prices);
    SPOT_RESOURCES.forEach((r, k) => series[k].push(marketQuote(prices[r], event.multiplier).div(base[r]).toNumber()));
  }
  vi.restoreAllMocks();
  return series;
}

/** Доход лучшей пары порогов за час, в долях цены полного склада этих ресурсов. */
function bestCycleIncome(series: number[][], terms: { sell: number; buy: number }): number {
  let best = 0;
  for (let low = 0.5; low <= 1.1; low += 0.05) {
    for (let high = 1; high <= 2; high += 0.05) {
      let profit = 0;
      for (const line of series) {
        let paid = 0;
        for (const quote of line) {
          if (!paid && quote <= low) paid = quote * terms.buy;
          else if (paid && quote >= high) {
            profit += quote * terms.sell - paid;
            paid = 0;
          }
        }
      }
      best = Math.max(best, profit);
    }
  }
  return best / series.length / HOURS;
}

/** Склад новой игры, забитый под завязку, по базовым ценам. */
const startStockValue = () => {
  const base = baseMarketPricesSnapshot();
  return SPOT_RESOURCES.reduce((sum, r) => sum + base[r].mul(INITIAL_RESOURCES[r].max).toNumber(), 0);
};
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
      expect(sellUnitPrice(dear, terms).lt(buyUnitPrice(cheap, terms)), JSON.stringify(terms)).toBe(true);
    }
  });

  it('остаются заметными: в дефицит своё продаётся дороже хотя бы на 15%', () => {
    expect(Math.max(...MARKET_EVENTS.map((e) => e.multiplier))).toBeGreaterThanOrEqual(1.15);
  });
});

describe('«покупаю на дне, продаю на пике»', () => {
  it('приносит не больше двух процентов дохода базы второй главы', () => {
    const income = bestCycleIncome(quotes(72), PLAIN) * startStockValue();
    expect(income / CHAPTER_TWO_INCOME).toBeLessThan(0.02);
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
    const income = bestCycleIncome(quotes(72), PLAIN) * startStockValue();
    expect(income / CHAPTER_TWO_INCOME).toBeGreaterThan(1);
  });
});

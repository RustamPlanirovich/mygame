/** Лимитные ордера рынка базы: деньги и товар не теряются и не берутся из воздуха (п. 32, 130). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import type { TradingOrder } from '../gameTypes';
import { buyOrderCollateral, settleLimitOrders } from './marketOrders';
import { tradeTerms } from './marketPrice';

const PLAIN = tradeTerms({ policyTradePrice: 1, sellCredits: 1, tradeMargin: 1 });
const RICH = tradeTerms({ policyTradePrice: 1.25, sellCredits: 1.3, tradeMargin: 1.5 });
const NOW = 1_000_000;

const order = (patch: Partial<TradingOrder>): TradingOrder => ({
  id: 'o1',
  resource: 'steel',
  type: 'sell',
  targetPrice: D(10),
  amount: D(2),
  collateral: D(2),
  placedAt: NOW - 1000,
  expiresAt: NOW + 1000,
  ...patch,
});
const buy = (target: number, amount: number, terms = PLAIN) =>
  order({ type: 'buy', targetPrice: D(target), amount: D(amount), collateral: buyOrderCollateral(D(target), D(amount), terms) });
const settle = (orders: TradingOrder[], quote: number, terms = PLAIN) =>
  settleLimitOrders({ orders, now: NOW, quoteOf: () => D(quote), terms });

describe('лимитные ордера', () => {
  it('ничего не закрылось — та же ссылка на список', () => {
    const orders = [order({ targetPrice: D(20) }), buy(5, 1)];
    const out = settle(orders, 10);
    expect(out.orders).toBe(orders);
    expect(out.credits.toNumber()).toBe(0);
    expect(out.goods).toEqual({});
  });

  it('продажа исполняется по цене рынка, а не по цели', () => {
    const out = settle([order({})], 12);
    expect(out.orders).toHaveLength(0);
    expect(out.credits.toNumber()).toBeCloseTo(24, 9);
  });

  it('покупка возвращает неизрасходованный залог', () => {
    const out = settle([buy(10, 3)], 8);
    expect(out.goods.steel?.toNumber()).toBe(3);
    expect(out.credits.toNumber()).toBeCloseTo((10 - 8) * 1.3 * 3, 9);
  });

  it('покупка ровно по цели исполняется без сдачи', () => {
    const out = settle([buy(10, 3)], 10);
    expect(out.goods.steel?.toNumber()).toBe(3);
    expect(out.credits.toNumber()).toBeCloseTo(0, 9);
  });

  it('истёкший ордер возвращает залог целиком', () => {
    const expired = { expiresAt: NOW };
    const out = settle([{ ...buy(10, 2), ...expired }, order({ ...expired, resource: 'ore', collateral: D(7) })], 10);
    expect(out.orders).toHaveLength(0);
    expect(out.credits.toNumber()).toBeCloseTo(26, 9);
    expect(out.goods.ore?.toNumber()).toBe(7);
  });

  it('залог старых условий не покрывает новую цену — ордер ждёт, а не уходит в минус', () => {
    const old = buy(10, 1, PLAIN);
    expect(settle([old], 10, RICH).orders).toHaveLength(1);
    expect(settle([old], 1, RICH).goods.steel?.toNumber()).toBe(1);
  });

  it('встречные ордера при одной цене — убыток при любых бонусах', () => {
    for (const terms of [PLAIN, RICH]) {
      const purchase = buy(10, 5, terms);
      const bought = settle([purchase], 10, terms);
      const sold = settle([order({ amount: bought.goods.steel, collateral: bought.goods.steel })], 10, terms);
      const spent = D(purchase.collateral).sub(bought.credits);
      expect(sold.credits.lt(spent)).toBe(true);
    }
  });
});

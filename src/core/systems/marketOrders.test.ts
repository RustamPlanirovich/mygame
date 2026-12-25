/** Лимитные ордера рынка базы: деньги и товар не теряются и не берутся из воздуха (п. 32, 130). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import type { TradingOrder } from '../gameTypes';
import { buyOrderCollateral, closedOrderNotice, orderPriceFactor, orderRefusal, orderShownPrice, settleLimitOrders } from './marketOrders';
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
  order({ type: 'buy', targetPrice: D(target), amount: D(amount), collateral: buyOrderCollateral(D(target), D(amount), terms, 'steel') });
const settle = (orders: TradingOrder[], quote: number, terms = PLAIN, room = 1e9) =>
  settleLimitOrders({ orders, now: NOW, quoteOf: () => D(quote), terms, roomOf: () => D(room) });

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

  it('истёкшая продажа при полном складе: излишек продан по рынку, а не сожжён (bigplan 71, А4)', () => {
    const expired = order({ expiresAt: NOW, amount: D(7), collateral: D(7) });
    const out = settle([expired], 10, PLAIN, 3);
    expect(out.goods.steel?.toNumber()).toBe(3);
    expect(out.credits.toNumber()).toBeCloseTo(40, 9);
    expect(out.sold).toHaveLength(1);
    expect(out.sold[0].amount.toNumber()).toBe(4);
    // Два ордера на один ресурс делят одно свободное место.
    expect(settle([expired, expired], 10, PLAIN, 10).sold[0].amount.toNumber()).toBe(4);
  });

  it('покупка берёт, сколько помещается; остаток ждёт со своей частью залога', () => {
    const out = settle([buy(10, 4)], 8, PLAIN, 1);
    expect(out.goods.steel?.toNumber()).toBe(1);
    expect(out.orders).toHaveLength(1);
    expect(D(out.orders[0].amount).toNumber()).toBe(3);
    expect(D(out.orders[0].collateral).toNumber()).toBeCloseTo(13 * 3, 9);
    expect(out.credits.toNumber()).toBeCloseTo(13 - 8 * 1.3, 9);
    const full = [buy(10, 4)];
    expect(settle(full, 8, PLAIN, 0).orders).toBe(full);
  });

  it('купить в кризис и вернуть излишек с продажи — всегда убыток', () => {
    for (const quote of [1, 4, 10]) {
      const purchase = buy(quote, 5);
      const spent = D(purchase.collateral).sub(settle([purchase], quote).credits);
      const back = settle([order({ expiresAt: NOW, amount: D(5), collateral: D(5) })], quote, PLAIN, 0);
      expect(back.credits.lt(spent)).toBe(true);
    }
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

describe('почему ордер не разместить (bigplan 73)', () => {
  const ask = (patch: Partial<Parameters<typeof orderRefusal>[0]>) =>
    orderRefusal({ type: 'buy', targetPrice: D(10), amount: D(2), collateral: D(26), credits: D(100), have: D(0), lock: null, ...patch });

  it('у каждой помехи своё слово, у готового ордера — ни одного', () => {
    expect(ask({})).toBeNull();
    expect(ask({ targetPrice: D(0) })).toMatch(/цену/);
    expect(ask({ amount: D(0) })).toMatch(/количество/);
    expect(ask({ credits: D(20) })).toMatch(/Нужно 26/);
    expect(ask({ lock: 'Изучите «Нефтедобыча».' })).toMatch(/Нефтедобыча/);
  });

  it('продаже кредиты и замок покупки не помеха, нужен только товар', () => {
    const sell = { type: 'sell' as const, collateral: D(2), credits: D(0), lock: 'закрыто' };
    expect(ask({ ...sell, have: D(2) })).toBeNull();
    expect(ask({ ...sell, have: D(1) })).toMatch(/На складе только/);
  });
});

describe('закрытый ордер сообщает о себе (bigplan 77)', () => {
  const said = (out: ReturnType<typeof settle>) => out.closed.map((c) => closedOrderNotice(c, 'Сталь')).map((n) => `${n.title}. ${n.message}`);

  it('исполнен и истёк — разные слова, и числа в них те же, что ушли в кассу', () => {
    expect(said(settle([order({ amount: D(200), collateral: D(200) })], 12))).toEqual(['Ордер исполнен: продано. Сталь: 200 за 2.40K ₡.']);
    expect(said(settle([buy(10, 3)], 8))).toEqual(['Ордер исполнен: куплено. Сталь: 3 за 31.2 ₡. Вернулось 7.80 ₡.']);
    expect(said(settle([{ ...buy(10, 2), expiresAt: NOW }], 20))).toEqual(['Ордер истёк: цена не дошла. Сталь: ничего не куплено. Вернулось 26.0 ₡.']);
    expect(said(settle([order({ expiresAt: NOW })], 5))).toEqual(['Ордер истёк: цена не дошла. Сталь: 2 снова на складе.']);
  });

  it('ждущий ордер и купленный частью молчат, а в итог частями купленное входит', () => {
    const part = settle([buy(10, 4)], 8, PLAIN, 1);
    expect(part.closed).toEqual([]);
    expect(settle(part.orders, 20).closed).toEqual([]);
    expect(said(settle(part.orders, 8))).toEqual(['Ордер исполнен: куплено. Сталь: 4 за 41.6 ₡. Вернулось 7.80 ₡.']);
    expect(said(settle([{ ...part.orders[0], expiresAt: NOW }], 8))).toEqual(['Ордер истёк: куплена часть. Сталь: 1 за 10.4 ₡. Вернулось 39.0 ₡.']);
  });

  it('истёкшая продажа, не поместившаяся на склад, говорит об этом один раз — тревогой о полном складе', () => {
    const out = settle([order({ expiresAt: NOW, amount: D(7), collateral: D(7) })], 10, PLAIN, 3);
    expect(out.sold).toHaveLength(1);
    expect(out.closed).toEqual([]);
  });
});

describe('ордер говорит ценами «Торговли» (bigplan 77)', () => {
  it('назвал 100 ₡ за штуку — столько и спишется, и в списке стоит то же число', () => {
    for (const terms of [PLAIN, RICH]) {
      const quote = D(100).div(orderPriceFactor('buy', terms, 'weapon'));
      const collateral = buyOrderCollateral(quote, D(7), terms, 'weapon');
      expect(collateral.toNumber()).toBeCloseTo(700, 6);
      const placed = order({ type: 'buy', resource: 'weapon', targetPrice: quote, amount: D(7), collateral });
      expect(orderShownPrice(placed, terms).toNumber()).toBeCloseTo(100, 6);
    }
  });

  it('продажа по 100 ₡ приносит не меньше 100 за штуку и ждёт, пока «Торговля» даёт меньше', () => {
    const quote = D(100).div(orderPriceFactor('sell', RICH, 'steel'));
    const placed = order({ targetPrice: quote });
    expect(orderShownPrice(placed, RICH).toNumber()).toBeCloseTo(100, 6);
    expect(settle([placed], quote.toNumber() * 1.0001, RICH).credits.toNumber()).toBeGreaterThanOrEqual(200);
    expect(settle([placed], quote.toNumber() * 0.99, RICH).orders).toHaveLength(1);
  });
});

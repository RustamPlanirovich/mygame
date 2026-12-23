/**
 * ЛИМИТНЫЕ ОРДЕРА РЫНКА БАЗЫ — исполнение и истечение (аудит 12.2026, п. 32, 130).
 *
 * ЧТО ЛОМАЛОСЬ. Выручка и возвращённый залог складывались в локальную переменную внутри
 * обновления рынка, а ниже по тику кредиты считались заново из прежнего состояния: продажа на
 * 20 ₡ и истёкшая покупка с залогом 26 ₡ давали ноль. Теперь модуль ВОЗВРАЩАЕТ сумму, а тик
 * отдаёт её в общую генерацию валют — вторым владельцем кредитов ордера больше не становятся.
 *
 * ЦЕНА. Ордер — это та же сделка, что и ручная, только совершённая в нужный момент, поэтому
 * цена берётся из marketPrice.ts. Целевая цена сравнивается с котировкой (её игрок видит как
 * «Текущая цена»), а расчёт идёт по цене покупки или продажи на этот момент: покупателю
 * возвращается неизрасходованный залог, продавец получает не цель, а рынок.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { TradeResourceType, TradingOrder } from '../gameTypes';
import { buyUnitPrice, sellUnitPrice, type TradeTerms } from './marketPrice';

/** Залог ордера на покупку: сколько кредитов замораживается при размещении. */
export const buyOrderCollateral = (targetPrice: Decimal, amount: Decimal, terms: TradeTerms): Decimal =>
  buyUnitPrice(targetPrice, terms).mul(amount);

export interface OrdersSettlement {
  /** Оставшиеся ордера. Та же ссылка, если ничего не закрылось. */
  orders: TradingOrder[];
  /** Кредиты к начислению: выручка, возвращённые залоги и сдача с покупок. */
  credits: Decimal;
  /** Товар на склад базы: купленное и возвращённый залог продаж. */
  goods: Partial<Record<TradeResourceType, Decimal>>;
}

export function settleLimitOrders(input: {
  orders: TradingOrder[];
  now: number;
  /** Котировка ресурса: цена × событие рынка. */
  quoteOf: (resource: TradeResourceType) => Decimal;
  terms: TradeTerms;
}): OrdersSettlement {
  const { orders, now, quoteOf, terms } = input;
  let credits = D(0);
  const goods: OrdersSettlement['goods'] = {};
  const addGoods = (resource: TradeResourceType, amount: Decimal) => {
    goods[resource] = (goods[resource] ?? D(0)).add(amount);
  };

  const left = orders.filter((order) => {
    if (order.expiresAt <= now) {
      if (order.type === 'buy') credits = credits.add(order.collateral);
      else addGoods(order.resource, D(order.collateral));
      return false;
    }

    const quote = quoteOf(order.resource);
    if (order.type === 'sell') {
      if (quote.lt(order.targetPrice)) return true;
      credits = credits.add(sellUnitPrice(quote, terms).mul(order.amount));
      return false;
    }

    /*
     * Вторая проверка — для ордеров, размещённых на других условиях (старый сейв, купленная
     * после размещения «Маржа»): дороже залога ордер не исполняется, а ждёт или истекает.
     * Допуск — на округление: залог старых ордеров умножали в другом порядке.
     */
    const collateral = D(order.collateral);
    const cost = buyUnitPrice(quote, terms).mul(order.amount);
    if (quote.gt(order.targetPrice) || cost.gt(collateral.mul(1 + 1e-9))) return true;
    addGoods(order.resource, D(order.amount));
    credits = credits.add(collateral.sub(cost).max(D(0)));
    return false;
  });

  return { orders: left.length === orders.length ? orders : left, credits, goods };
}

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
 *
 * ПОЛНЫЙ СКЛАД (bigplan 71, А4). Товар клали в буфер базы целиком, а следующий шаг срезал его по
 * вместимости: истёкшая продажа и исполненная покупка молча сжигали груз. Теперь покупка берёт, сколько
 * помещается, а остаток ордера ждёт; возвращённый с продажи излишек продаётся по рынку. Доля базовой
 * цены, как у наград, здесь не годится: в кризис она выше рынка, и круг «купил — отменил» печатал бы ₡.
 */

import type Decimal from 'break_eternity.js';
import { D, formatNumber } from '../math/format';
import type { TradeResourceType, TradingOrder } from '../gameTypes';
import { buyUnitPrice, sellUnitPrice, type TradeTerms } from './marketPrice';

/** Залог ордера на покупку: сколько кредитов замораживается при размещении. */
export const buyOrderCollateral = (
  targetPrice: Decimal,
  amount: Decimal,
  terms: TradeTerms,
  resource: TradeResourceType,
): Decimal => buyUnitPrice(targetPrice, terms, resource).mul(amount);

/** Почему ордер не разместить; null — можно. Серая кнопка без слов оставляла гадать, чего не хватает (bigplan 73). */
export function orderRefusal(input: {
  type: TradingOrder['type'];
  targetPrice: Decimal;
  amount: Decimal;
  collateral: Decimal;
  credits: Decimal;
  have: Decimal;
  /** Чем закрыта покупка этого товара (spotBuyLock). */
  lock: string | null;
}): string | null {
  const { type, targetPrice, amount, collateral, credits, have, lock } = input;
  if (type === 'buy' && lock) return lock;
  if (amount.lte(0)) return 'Укажите количество.';
  if (targetPrice.lte(0)) return 'Укажите цену.';
  if (type === 'buy') return credits.gte(collateral) ? null : `Залог — ${formatNumber(collateral)} ₡, а в кассе базы ${formatNumber(credits)} ₡.`;
  return have.gte(collateral) ? null : `На складе только ${formatNumber(have)}.`;
}

export interface OrdersSettlement {
  /** Оставшиеся ордера. Та же ссылка, если ничего не закрылось. */
  orders: TradingOrder[];
  /** Кредиты к начислению: выручка, возвращённые залоги и сдача с покупок. */
  credits: Decimal;
  /** Товар на склад базы: купленное и возвращённый залог продаж. Всё это помещается. */
  goods: Partial<Record<TradeResourceType, Decimal>>;
  /** Не поместившееся при возврате — уже продано, выручка внутри `credits`. */
  sold: SoldOverflow[];
}

export interface SoldOverflow {
  resource: TradeResourceType;
  amount: Decimal;
  credits: Decimal;
}

/** Возврат товара с закрытой продажи: сколько ляжет на склад, а что не влезло — по цене рынка. */
export function returnSaleCollateral(order: TradingOrder, room: Decimal, quote: Decimal, terms: TradeTerms) {
  const collateral = D(order.collateral);
  const back = collateral.min(room.max(D(0)));
  const amount = collateral.sub(back);
  const sold: SoldOverflow | null = amount.gt(0)
    ? { resource: order.resource, amount, credits: sellUnitPrice(quote, terms).mul(amount) }
    : null;
  return { back, sold };
}

export function settleLimitOrders(input: {
  orders: TradingOrder[];
  now: number;
  /** Котировка ресурса: цена × событие рынка. */
  quoteOf: (resource: TradeResourceType) => Decimal;
  terms: TradeTerms;
  /** Сколько ещё помещается на склад базы. */
  roomOf: (resource: TradeResourceType) => Decimal;
}): OrdersSettlement {
  const { orders, now, quoteOf, terms, roomOf } = input;
  let credits = D(0);
  const goods: OrdersSettlement['goods'] = {};
  const addGoods = (resource: TradeResourceType, amount: Decimal) => {
    if (amount.gt(0)) goods[resource] = (goods[resource] ?? D(0)).add(amount);
  };
  const roomLeft = (resource: TradeResourceType) => roomOf(resource).sub(goods[resource] ?? D(0)).max(D(0));
  const sold: SoldOverflow[] = [];

  const left: TradingOrder[] = [];
  let changed = false;
  for (const order of orders) {
    const next = settle(order);
    if (next) left.push(next);
    if (next !== order) changed = true;
  }

  return { orders: changed ? left : orders, credits, goods, sold };

  /** Что осталось от ордера: он сам, его неисполненная часть или null. */
  function settle(order: TradingOrder): TradingOrder | null {
    if (order.expiresAt <= now) {
      if (order.type === 'buy') {
        credits = credits.add(order.collateral);
        return null;
      }
      const returned = returnSaleCollateral(order, roomLeft(order.resource), quoteOf(order.resource), terms);
      addGoods(order.resource, returned.back);
      if (returned.sold) {
        sold.push(returned.sold);
        credits = credits.add(returned.sold.credits);
      }
      return null;
    }

    const quote = quoteOf(order.resource);
    if (order.type === 'sell') {
      if (quote.lt(order.targetPrice)) return order;
      credits = credits.add(sellUnitPrice(quote, terms).mul(order.amount));
      return null;
    }

    /*
     * Вторая проверка — для ордеров, размещённых на других условиях (старый сейв, купленная
     * после размещения «Маржа»): дороже залога ордер не исполняется, а ждёт или истекает.
     * Допуск — на округление: залог старых ордеров умножали в другом порядке.
     */
    const collateral = D(order.collateral);
    const amount = D(order.amount);
    const unit = buyUnitPrice(quote, terms, order.resource);
    if (quote.gt(order.targetPrice) || unit.mul(amount).gt(collateral.mul(1 + 1e-9))) return order;
    const room = roomLeft(order.resource);
    if (room.gte(amount)) {
      addGoods(order.resource, amount);
      credits = credits.add(collateral.sub(unit.mul(amount)).max(D(0)));
      return null;
    }
    // Крохи не выкупаем: иначе почти полный склад дробил бы ордер на каждом обновлении цен.
    if (room.lt(1)) return order;
    const share = collateral.mul(room.div(amount));
    addGoods(order.resource, room);
    credits = credits.add(share.sub(unit.mul(room)).max(D(0)));
    return { ...order, amount: amount.sub(room), collateral: collateral.sub(share) };
  }
}

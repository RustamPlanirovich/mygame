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
import { buyMultiplier, buyUnitPrice, sellUnitPrice, type TradeTerms } from './marketPrice';
import { pieces } from './spotDeal';

/** Залог ордера на покупку: сколько кредитов замораживается при размещении. */
export const buyOrderCollateral = (
  targetPrice: Decimal,
  amount: Decimal,
  terms: TradeTerms,
  resource: TradeResourceType,
): Decimal => buyUnitPrice(targetPrice, terms, resource).mul(amount);

/**
 * Во сколько раз цена, которую видит игрок, больше котировки, — для разговора об ордере (bigplan 77). Ордер хранит и
 * сравнивает котировку, а форма просила её же: «сейчас 85.9» рядом с «Купить по 192 ₡» на соседней вкладке.
 */
export const orderPriceFactor = (type: TradingOrder['type'], terms: TradeTerms, resource: TradeResourceType): number =>
  type === 'buy' ? buyMultiplier(terms, resource) : terms.sell;

/** По какой цене за штуку ждёт стоящий ордер. У покупки — из залога: условия могли смениться после размещения. */
export const orderShownPrice = (order: TradingOrder, terms: TradeTerms): Decimal =>
  order.type === 'buy' && D(order.amount).gt(0)
    ? D(order.collateral).div(order.amount)
    : D(order.targetPrice).mul(terms.sell);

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
  if (type === 'buy') return credits.gte(collateral) ? null : `Нужно ${formatNumber(collateral)} ₡, а в кассе базы ${formatNumber(credits)} ₡.`;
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
  /** Ордера, которых больше нет: игрок узнавал об этом, только зайдя на вкладку (bigplan 77). */
  closed: ClosedOrder[];
}

export interface ClosedOrder {
  type: TradingOrder['type'];
  resource: TradeResourceType;
  /** Исполнен целиком; иначе истёк. */
  filled: boolean;
  /** Сколько куплено или продано за всю жизнь ордера; у истёкшего — сколько успели. */
  amount: Decimal;
  /** Сколько за это заплачено или получено. */
  credits: Decimal;
  /** Что вернулось: кредиты за невыкупленное или сдача, товар — у истёкшей продажи. */
  returned: Decimal;
}

/** Уведомление о закрытом ордере; `name` — подпись товара. */
export function closedOrderNotice(order: ClosedOrder, name: string): { type: 'success' | 'info'; title: string; message: string } {
  const { type, filled, amount, credits, returned } = order;
  if (type === 'sell') {
    return filled
      ? { type: 'success', title: 'Ордер исполнен: продано', message: `${name}: ${pieces(amount)} за ${formatNumber(credits)} ₡.` }
      : { type: 'info', title: 'Ордер истёк: цена не дошла', message: `${name}: ${pieces(returned)} снова на складе.` };
  }
  const back = returned.gte(0.01) ? ` Вернулось ${formatNumber(returned)} ₡.` : '';
  if (filled) return { type: 'success', title: 'Ордер исполнен: куплено', message: `${name}: ${pieces(amount)} за ${formatNumber(credits)} ₡.${back}` };
  return amount.gt(0)
    ? { type: 'info', title: 'Ордер истёк: куплена часть', message: `${name}: ${pieces(amount)} за ${formatNumber(credits)} ₡.${back}` }
    : { type: 'info', title: 'Ордер истёк: цена не дошла', message: `${name}: ничего не куплено.${back}` };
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
  const closed: ClosedOrder[] = [];
  const close = (order: TradingOrder, filled: boolean, amount: Decimal, paid: Decimal, returned: Decimal) =>
    closed.push({
      type: order.type,
      resource: order.resource,
      filled,
      amount: amount.add(order.boughtAmount ?? 0),
      credits: paid.add(order.boughtCredits ?? 0),
      returned,
    });

  const left: TradingOrder[] = [];
  let changed = false;
  for (const order of orders) {
    const next = settle(order);
    if (next) left.push(next);
    if (next !== order) changed = true;
  }

  return { orders: changed ? left : orders, credits, goods, sold, closed };

  /** Что осталось от ордера: он сам, его неисполненная часть или null. */
  function settle(order: TradingOrder): TradingOrder | null {
    if (order.expiresAt <= now) {
      if (order.type === 'buy') {
        credits = credits.add(order.collateral);
        close(order, false, D(0), D(0), D(order.collateral));
        return null;
      }
      const returned = returnSaleCollateral(order, roomLeft(order.resource), quoteOf(order.resource), terms);
      addGoods(order.resource, returned.back);
      // О проданном излишке говорит своё, тревожное уведомление — второе о том же ордере ни к чему.
      if (returned.sold) {
        sold.push(returned.sold);
        credits = credits.add(returned.sold.credits);
      } else {
        close(order, false, D(0), D(0), returned.back);
      }
      return null;
    }

    const quote = quoteOf(order.resource);
    if (order.type === 'sell') {
      if (quote.lt(order.targetPrice)) return order;
      const earned = sellUnitPrice(quote, terms).mul(order.amount);
      credits = credits.add(earned);
      close(order, true, D(order.amount), earned, D(0));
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
      const change = collateral.sub(unit.mul(amount)).max(D(0));
      credits = credits.add(change);
      close(order, true, amount, unit.mul(amount), change);
      return null;
    }
    // Крохи не выкупаем: иначе почти полный склад дробил бы ордер на каждом обновлении цен.
    if (room.lt(1)) return order;
    const share = collateral.mul(room.div(amount));
    addGoods(order.resource, room);
    credits = credits.add(share.sub(unit.mul(room)).max(D(0)));
    return {
      ...order,
      amount: amount.sub(room),
      collateral: collateral.sub(share),
      boughtAmount: D(order.boughtAmount ?? 0).add(room),
      boughtCredits: D(order.boughtCredits ?? 0).add(unit.mul(room)),
    };
  }
}

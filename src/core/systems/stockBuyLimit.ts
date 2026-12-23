/**
 * ДНЕВНОЙ ЛИМИТ ПОКУПКИ АКЦИЙ (аудит 12.2026, п. 129).
 *
 * Почему лимит на ОБОРОТ покупок, а не на размер портфеля: предсказуемы колебания цен, и прибыль
 * приносит число кругов «купил — продал». Продажа лимит не возвращает, иначе круги снова были бы
 * бесплатными. Почему от чистой стоимости, а не фиксированная сумма: у базы на первом часу и
 * у базы на сотом разные деньги, и одно число либо душит первую, либо не замечает вторая.
 */
import type Decimal from 'break_eternity.js';
import { D } from '../math/format';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface StockBuyDay {
  /** Номер суток UTC по часам сервера: перевод часов у игрока лимит не обновляет. */
  day: number;
  /** Куплено за эти сутки, ₡. */
  bought: string;
}

export interface StockBuyAllowance {
  /** Лимит на сутки. */
  limit: Decimal;
  /** Сколько ещё можно купить сегодня. */
  left: Decimal;
  /** Счётчик, приведённый к текущим суткам. */
  state: StockBuyDay;
}

export function stockBuyAllowance(input: {
  netWorth: Decimal;
  percent: number;
  floor: number;
  timeMs: number;
  state: StockBuyDay;
}): StockBuyAllowance {
  const day = Math.floor(input.timeMs / DAY_MS);
  const state = input.state.day === day ? input.state : { day, bought: '0' };
  const limit = input.netWorth.mul(input.percent / 100).max(input.floor);
  return { limit, left: limit.sub(D(state.bought)).max(0), state };
}

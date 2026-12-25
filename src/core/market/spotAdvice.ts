/**
 * «В „Торговле“ за то же дадут больше» — для формы заявки другим игрокам (bigplan 77).
 *
 * Биржа игроков стоит рядом с рынком базы, а цену рынка знала только соседняя вкладка: лёд продавали игроку по 2,65,
 * когда рынок в ту же секунду платил 4,87. Сравниваем то, что игрок получит или отдаст на самом деле, — с комиссией.
 */
import type Decimal from 'break_eternity.js';
import type { OrderType } from '../gameTypes.market';

export interface SpotPrices {
  /** null — рынок базы этот товар не продаёт. */
  buy: Decimal | null;
  sell: Decimal;
}

/** Цена рынка базы, если она выгоднее заявки; null — заявка не хуже или цены ещё нет. */
export function betterOnSpot(type: OrderType, price: Decimal, feePercent: number, spot: SpotPrices): Decimal | null {
  if (price.lte(0)) return null;
  if (type === 'sell') return spot.sell.gt(price.mul(1 - feePercent / 100)) ? spot.sell : null;
  return spot.buy?.lt(price.mul(1 + feePercent / 100)) ? spot.buy : null;
}

/**
 * Чья строка в книге заявок (bigplan 77). Книга складывает заявки одной цены, и своя выглядела чужой: игрок нажимал на
 * собственную цену и готовил сделку с самим собой, которую биржа не проводит.
 */
import type { MarketOrderDTO, OrderType } from '../gameTypes.market';

export type LevelOwner = 'mine' | 'shared' | 'others';

type Order = Pick<MarketOrderDTO, 'type' | 'resource' | 'pricePerUnit' | 'status'>;

export function levelOwner(
  level: { price: string; orderCount: number },
  side: OrderType,
  resource: string,
  myOrders: readonly Order[],
): LevelOwner {
  // Цены сравниваем числом: сервер пишет их то «5», то «5.000000».
  const mine = myOrders.filter(
    (o) => (o.status === 'open' || o.status === 'partial') && o.type === side && o.resource === resource && Number(o.pricePerUnit) === Number(level.price),
  ).length;
  if (mine === 0) return 'others';
  return mine >= level.orderCount ? 'mine' : 'shared';
}

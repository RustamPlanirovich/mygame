/**
 * Почему Торговец не меняется прямо сейчас — с числом, а не «не хватает» (bigplan 73).
 *
 * Причина жила в подсказке по наведению: на телефоне кнопка просто не нажималась.
 */
import type Decimal from 'break_eternity.js';
import type { TraderDeal } from '../constants/npcTrader';
import { resourceLabel } from '../i18n/label';
import { D } from '../math/format';
import { pieces } from './spotDeal';

export function traderDealRefusal(
  deal: Pick<TraderDeal, 'wants' | 'wantsAmount' | 'gives' | 'givesAmount'>,
  base: { stock: Decimal; room: Decimal },
): string | null {
  const lack = D(deal.wantsAmount).sub(base.stock);
  if (lack.gt(0)) return `Не хватает: ${resourceLabel(deal.wants)}, ${pieces(lack.ceil())}.`;
  // Груз, который не влезет, срезал бы ближайший шаг: заплатили бы за половину (acceptTraderDeal его тоже не берёт).
  const crowded = D(deal.givesAmount).sub(base.room.max(0));
  if (crowded.gt(0)) return `Склад «${resourceLabel(deal.gives)}» тесен: нужно ещё места на ${pieces(crowded.ceil())}.`;
  return null;
}

/** `amount` — сколько возьмёт за раз (quoteTraderSale). */
export function traderSaleRefusal(amount: number, demandLeft: number): string | null {
  if (amount > 0) return null;
  return demandLeft <= 0 ? 'Больше не возьмёт до новых предложений.' : 'На складе этого нет.';
}

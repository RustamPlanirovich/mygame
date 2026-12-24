/**
 * Когда торговец принесёт новое (bigplan 71). «Загляните позже» не говорило, позже — это когда, хотя
 * срок в состоянии лежит. Прошедший срок не показываем: на карте, где есть все жилы, торговцу нечего
 * предложить, и обещание «вот-вот» висело бы вечно.
 */

import type { NpcTraderState } from '../constants/npcTrader';
import { formatRemaining } from './jobs';

export function traderRefreshLine(
  trader: Pick<NpcTraderState, 'refreshAt' | 'firstDealDone' | 'deals'>,
  now: number,
): string | null {
  // Обучающая сделка ждёт игрока сколько угодно — обновляться нечему.
  if (!trader.firstDealDone) return null;
  const left = trader.refreshAt - now;
  if (left > 0) return `Новые предложения и спрос — через ${formatRemaining(left)}.`;
  return trader.deals.length === 0 ? 'Загляните позже.' : null;
}

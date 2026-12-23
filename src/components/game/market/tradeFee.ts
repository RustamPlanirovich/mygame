/**
 * Моя комиссия в одной сделке (аудит 12.2026, п. 194).
 *
 * В поле `fee` лежит сумма комиссий ОБЕИХ сторон, и таблица показывала её как уплаченную
 * игроком — вдвое больше правды. Доля считается тем же правилом, что и «Моя маржа» рядом:
 * два числа на одном экране обязаны сходиться.
 */

import { tradeMargin, type MarginTrade } from '../../../core/market/tradeMargin';

export function myTradeFee(trade: MarginTrade, myId: string | null | undefined): number {
  return tradeMargin([trade], myId, Infinity, trade.executedAt).fees;
}

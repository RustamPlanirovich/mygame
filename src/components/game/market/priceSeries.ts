/**
 * Точки графика цены общей биржи (bigplan 73).
 *
 * Список под графиком показывает последнюю сделку за сутки, а график после сделки шёл дальше по котировкам
 * симулятора: линия стали кончалась на 13,2, под ней стояло 16,60. Правило у обоих одно: свежая сделка важнее
 * котировки (server/market-prices.js, describeMarketPrice), — поэтому после сделки линия держится на её цене
 * до следующей. Окно графика — те же сутки, так что «свежая» здесь любая сделка из окна.
 */

import type { PricePointDTO } from '../../../core/gameTypes.market';

export interface PriceSeriesPoint {
  t: number;
  price: number;
  /** Откуда цена: сделка, последняя сделка до этой минуты или котировка. */
  source: 'deal' | 'lastDeal' | 'quote';
}

export function priceSeries(points: readonly PricePointDTO[]): PriceSeriesPoint[] {
  let lastDeal: number | null = null;
  return points.map(({ t, price, synthetic }) => {
    if (!synthetic) lastDeal = price;
    return lastDeal === null ? { t, price, source: 'quote' } : { t, price: lastDeal, source: synthetic ? 'lastDeal' : 'deal' };
  });
}

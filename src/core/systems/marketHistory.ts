/**
 * ИСТОРИЯ ЦЕН ДЛЯ ГРАФИКА «СПОТА»: сколько хранить и в каком виде.
 *
 * ЧТО БЫЛО НЕ ТАК (аудит 12.2026, п. 86). На каждый из 52 торгуемых ресурсов копилось по 180 точек с
 * временем и семнадцатью знаками цены — 491 КБ, от 64 до 95 % развитого сейва. Он уходит на сервер каждые
 * полминуты и целиком ложится в историю версий. Тогда оставили ряды четырёх ресурсов: остальные было негде
 * увидеть.
 *
 * Теперь «Торговля» торгует всеми (bigplan 73), и график нужен каждому. Точка — одно число: времени график не
 * показывает, а место оно занимало втрое больше цены. Пятьдесят два ряда выходят в 19 КБ против прежних
 * 9 КБ у четырёх.
 */

import type Decimal from 'break_eternity.js';
import type { TradeResourceType } from '../gameTypes';
import { MARKET_RESOURCES } from '../constants/market';
import { defineInt } from '../tuning/tuning';

/** Полчаса при обновлении цен раз в 30 секунд; на ширину графика это по точке на 6 пикселей. */
export const MARKET_HISTORY_POINTS = defineInt({
  key: 'market.history.points',
  group: 'Рынок',
  section: 'График цен',
  label: 'Точек на графике цены',
  hint: 'По точке на каждое обновление цен. Лежат в сохранении игрока: 100 точек — около 31 КБ',
  default: 60,
  min: 2,
  max: 180,
  step: 1,
});

/** Ряд цен ресурса, старые — в начале. */
export type PriceHistory = Partial<Record<TradeResourceType, number[]>>;

/** Четыре значащие цифры: столько показывают и подписи под графиком, а пятая стоила бы сейву 3 КБ. */
const chartPrice = (price: number): number => Number(price.toPrecision(4));

/**
 * Дописать текущие цены, вытеснив самые старые точки. Пишем котировку — вместе с событием рынка: без него график
 * показывал 8.74 там, где продают по 9.35, и «Экономический бум» на нём не был виден (bigplan 77).
 */
export function recordPrices(
  prev: PriceHistory | undefined,
  prices: Readonly<Record<TradeResourceType, Decimal>>,
  eventMultiplier = 1,
): PriceHistory {
  const limit = MARKET_HISTORY_POINTS.get();
  const next: PriceHistory = {};
  for (const res of MARKET_RESOURCES) {
    next[res] = [...(prev?.[res] ?? []), chartPrice(prices[res].toNumber() * eventMultiplier)].slice(-limit);
  }
  return next;
}

/**
 * История из сейва любой давности. Прежняя точка — объект `{ t, price }`, нынешняя — число; из ряда
 * берутся только последние точки. Ряда в сейве нет или он испорчен — ключа не будет: ряд новых товаров
 * начнётся со следующего обновления цен.
 */
export function compactHistory(raw: unknown): PriceHistory {
  const limit = MARKET_HISTORY_POINTS.get();
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: PriceHistory = {};
  for (const res of MARKET_RESOURCES) {
    const points = source[res];
    if (!Array.isArray(points)) continue;
    out[res] = points
      .slice(-limit)
      .map((p) => (p && typeof p === 'object' ? Number((p as { price?: unknown }).price) : typeof p === 'number' ? p : NaN))
      .filter((price) => Number.isFinite(price))
      .map(chartPrice);
  }
  return out;
}

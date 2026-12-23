/**
 * ИСТОРИЯ ЦЕН ДЛЯ ГРАФИКА СПОТ-РЫНКА: сколько хранить и чьи цены.
 *
 * ЧТО БЫЛО НЕ ТАК (аудит 12.2026, п. 86). На каждый из 52 торгуемых ресурсов копилось по 180
 * точек с семнадцатью знаками цены — 491 КБ, от 64 до 95 % развитого сейва. Он уходит на сервер
 * каждые полминуты и целиком ложится в историю версий. Читает же эти точки один график
 * (components/game/MarketPanel), и выбрать в нём можно только четыре ресурса из `SPOT_RESOURCES`:
 * остальные 48 рядов не видел никто. График биржи игроков, прогнозы и советник сюда не ходят, у
 * них свои источники.
 *
 * Поэтому пишем только ряды, которые можно показать, и не длиннее параметра редактора. Добавили
 * ресурс на спот — его ряд начнёт копиться сам.
 */

import type Decimal from 'break_eternity.js';
import type { TradeResourceType } from '../gameTypes';
import { defineInt } from '../tuning/tuning';

/** Ресурсы вкладки «Спот»: их кнопки и их графики. */
export const SPOT_RESOURCES: readonly TradeResourceType[] = ['ore', 'ice', 'carbon', 'steel'];

/** Полчаса при обновлении цен раз в 30 секунд; на ширину графика это по точке на 6 пикселей. */
export const MARKET_HISTORY_POINTS = defineInt({
  key: 'market.history.points',
  group: 'Рынок',
  section: 'График цен',
  label: 'Точек на графике цены',
  hint: 'По точке на каждое обновление цен. Лежат в сохранении игрока: 100 точек — около 16 КБ',
  default: 60,
  min: 2,
  max: 180,
  step: 1,
});

export interface PricePoint {
  t: number;
  price: string;
}

export type PriceHistory = Partial<Record<TradeResourceType, PricePoint[]>>;

/** Пяти значащих цифр хватает и линии, и подписям min/max; хвост double занимал бы треть точки. */
const chartPrice = (price: number): string => String(Number(price.toPrecision(5)));

/** Дописать текущие цены, вытеснив самые старые точки. */
export function recordPrices(
  prev: PriceHistory | undefined,
  prices: Readonly<Record<TradeResourceType, Decimal>>,
  now: number,
): PriceHistory {
  const limit = MARKET_HISTORY_POINTS.get();
  const next: PriceHistory = {};
  for (const res of SPOT_RESOURCES) {
    next[res] = [...(prev?.[res] ?? []), { t: now, price: chartPrice(prices[res].toNumber()) }].slice(-limit);
  }
  return next;
}

/**
 * История из сейва любой давности: только показываемые ряды и только последние точки. Так старый
 * сейв худеет при первом же открытии. Ряда в сейве нет или он испорчен — ключа не будет.
 */
export function compactHistory(raw: unknown): PriceHistory {
  const limit = MARKET_HISTORY_POINTS.get();
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: PriceHistory = {};
  for (const res of SPOT_RESOURCES) {
    const points = source[res];
    if (!Array.isArray(points)) continue;
    out[res] = points
      .slice(-limit)
      .map((p) => ({ t: Number(p?.t), price: Number(p?.price) }))
      .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.price))
      .map((p) => ({ t: p.t, price: chartPrice(p.price) }));
  }
  return out;
}

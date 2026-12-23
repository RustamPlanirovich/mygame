/**
 * СТАВКА РЕСУРСА «±N/с» — изменение склада базы за секунду, без разовых поступлений и скачков
 * (аудит 12.2026, п. 139).
 *
 * Ставку делили по одному шагу: 100 стали с ордера за 0,05 с показывались как +2000/с. Она же
 * уезжает в сейв и служит офлайн-доходом (offlineProgress.ts), то есть закрытая в этот миг
 * вкладка приносила полный склад за ночь. Одним сглаживанием это не лечится — даже сотая доля
 * такого всплеска за 8 часов заполнит склад, — поэтому разовые поступления (`oneOff`)
 * вычитаются, а сглаживание убирает дрожь: подвоз пачкой, удвоенный выпуск, полный склад.
 */

import Decimal from 'break_eternity.js';
import { D } from '../math/format';

/** За сколько секунд ставка проходит ~63% пути к новому значению. */
export const NET_RATE_SMOOTHING_SECONDS = 2;

/**
 * Экспоненциальное среднее. Доля зависит от `dt` через экспоненту, поэтому два шага по 0,05 с
 * дают ровно то же, что один по 0,1 с.
 */
export function smoothRate(prev: Decimal, instant: Decimal, dt: number, seconds: number): Decimal {
  if (!(seconds > 0) || !(dt > 0)) return instant;
  const next = prev.add(instant.sub(prev).mul(1 - Math.exp(-dt / seconds)));
  // Хвост экспоненты дальше доли промилле — уже не движение: ставка садится ровно на значение,
  // и «ноль» остаётся нулём для правил автоматизации и панелей.
  const gap = next.sub(instant).abs();
  return gap.lte(Decimal.max(instant.abs().mul(1e-4), D(1e-6))) ? instant : next;
}

export function netRatePerSecond(input: {
  /** Показанная ставка прошлого шага. */
  prev: Decimal;
  before: Decimal;
  after: Decimal;
  /** Вместимость склада: у полного склада разовое поступление влезло не целиком. */
  max: Decimal;
  /** Разовое поступление за этот шаг: ордер, экспедиция. */
  oneOff?: Decimal;
  dt: number;
}): Decimal {
  const { prev, before, after, max, oneOff, dt } = input;
  let delta = after.sub(before);
  // Большинство ресурсов на базе не движется вовсе — для них считать нечего.
  if (delta.eq(0) && prev.eq(0)) return prev;
  if (oneOff) delta = delta.sub(after.gte(max) ? oneOff.min(delta.max(D(0))) : oneOff);
  return smoothRate(prev, delta.div(dt), dt, NET_RATE_SMOOTHING_SECONDS);
}

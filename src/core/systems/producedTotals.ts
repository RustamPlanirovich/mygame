/**
 * СКОЛЬКО ПРОИЗВЕДЕНО ЗА ВСЁ ВРЕМЯ (аудит 12.2026, п. 167).
 *
 * Достижения «Произведите 50 000 стали» сверялись с запасом на складе: сталь, ушедшая в дело, не
 * считалась, а купленная на рынке — считалась. Поле `stats.lifetimeResourcesProduced` было с
 * самого начала, но никто его не заполнял.
 *
 * Считается выпуск зданий базы и платформ и офлайн-добыча — до вычета того, что здания съели.
 * Покупки, награды и трофеи сюда не входят. Энергии здесь нет: её итог — `meta.lifetimeEnergyProduced`.
 *
 * Выпуск шага копится рядом со стором и попадает в состояние раз в FLUSH_SECONDS: новый объект
 * `stats` на каждом шаге перерисовывал бы профиль, демонов и выбор карты десять раз в секунду.
 */

import type Decimal from 'break_eternity.js';
import type { ResourceType } from '../gameTypes';

export type ProducedTotals = Partial<Record<ResourceType, Decimal>>;

const FLUSH_SECONDS = 1;

export interface ProducedMeter {
  pending: ProducedTotals;
  seconds: number;
}

export const createProducedMeter = (): ProducedMeter => ({ pending: {}, seconds: 0 });

/** Записать выпуск. МУТИРУЕТ измеритель. */
export function noteProduced(meter: ProducedMeter, resource: ResourceType, amount: Decimal): void {
  if (resource === 'energy' || amount.lte(0)) return;
  const pending = meter.pending[resource];
  meter.pending[resource] = pending ? pending.add(amount) : amount;
}

/** Итоги вместе с прибавкой — новым объектом. */
export function addProduced(totals: ProducedTotals, gains: ProducedTotals): ProducedTotals {
  const next = { ...totals };
  for (const [key, amount] of Object.entries(gains)) {
    const resource = key as ResourceType;
    if (resource === 'energy' || !amount || amount.lte(0)) continue;
    next[resource] = next[resource]?.add(amount) ?? amount;
  }
  return next;
}

/** Конец шага: накопленное — в итоги, если подошёл срок; иначе те же итоги той же ссылкой. */
export function flushProduced(meter: ProducedMeter, totals: ProducedTotals, dt: number): ProducedTotals {
  meter.seconds += dt;
  if (meter.seconds < FLUSH_SECONDS || Object.keys(meter.pending).length === 0) return totals;
  const next = addProduced(totals, meter.pending);
  meter.pending = {};
  meter.seconds = 0;
  return next;
}

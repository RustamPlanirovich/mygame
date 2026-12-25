/**
 * ЧЕМ СНОС ОБЕРНЁТСЯ ДЛЯ ЭНЕРГИИ (bigplan 77). Окно подробно расписывало возврат и молчало о том, что без этого
 * генератора станция уйдёт в минус: узнавали уже по вставшим зданиям.
 */
import type Decimal from 'break_eternity.js';
import { D, formatRate } from '../math/format';
import { energyNet, type EnergyFlow, type EnergyRates } from './energyBalance';

/**
 * Прирост энергии после сноса, если он станет отрицательным; null — предупреждать не о чем: хватает и без этих
 * зданий, или сами они энергии не дают. Вклад клеток — из баланса шага, поэтому число сойдётся с шапкой.
 */
export function energyAfterDemolition(rates: EnergyRates, flows: EnergyFlow['tiles'], keys: Iterable<string>): Decimal | null {
  let given = 0;
  for (const key of new Set(keys)) given += flows[key] ?? 0;
  if (given <= 0) return null;
  const after = energyNet(rates).sub(D(given));
  return after.lt(0) ? after : null;
}

export const energyWarning = (after: Decimal | null): string | undefined =>
  after ? `После сноса энергия: −${formatRate(after.abs())}` : undefined;

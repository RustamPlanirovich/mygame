import type Decimal from 'break_eternity.js';
import { clamp01, computeShipExpeditionDurationMs, computeShipRewardMultiplier, computeShipSteelBonusChance } from '../constants/ship';
import { computeStarChartAnomalyChance, computeStarChartDurationMultiplier } from '../constants/starChart';
import type { ShipState, StarChartState } from '../gameTypes';
import { resourceLabel } from '../i18n/label';
import { D, formatNumber } from '../math/format';

/** Цена вылета — одна для списания и для кнопки. */
export const EXPEDITION_COST = { energy: D(180), steel: D(8) };

export interface ExpeditionPlan {
  durationMs: number;
  rewardMult: number;
  chances: { steel: number; anomaly: number };
}

/** Каким выйдет вылет сейчас. Панель повторяла эти формулы за стором и могла с ним разойтись (bigplan 73). */
export function expeditionPlan(
  ship: Pick<ShipState, 'installed'>,
  starChart: Pick<StarChartState, 'levels'>,
  success: number,
): ExpeditionPlan {
  const speedup = computeStarChartDurationMultiplier(starChart.levels.subspace ?? 0);
  return {
    durationMs: Math.max(5_000, Math.round(computeShipExpeditionDurationMs(ship.installed) * speedup)),
    rewardMult: computeShipRewardMultiplier(ship.installed),
    chances: expeditionChances(
      {
        steel: computeShipSteelBonusChance(ship.installed),
        anomaly: computeStarChartAnomalyChance(starChart.levels.anomaly ?? 0),
      },
      success,
    ),
  };
}

/**
 * Шансы вылета: бонусная сталь и аномалия.
 *
 * Провалиться экспедиция не может, поэтому «успех» артефактов («Маяк Древних», «Навигационный
 * Маяк») — это шанс находок; раньше его не читал никто (аудит 12.2026, п. 166). Считает одно
 * место и для запуска, и для панели.
 *
 * @param base    шансы корабля и сканеров без артефактов
 * @param success множитель артефактов, 1 — без них
 */
export function expeditionChances(
  base: { steel: number; anomaly: number },
  success: number,
): { steel: number; anomaly: number } {
  return { steel: clamp01(base.steel * success), anomaly: clamp01(base.anomaly * success) };
}

/**
 * Строка добычи в отчёте экспедиции (аудит 12.2026, п. 188).
 *
 * Отчёт печатал сырой id («steel: +120») и врал при полном складе: добыча кладётся в буфер базы, а
 * следом тик обрезает буфер по вместимости. Игрок читал «+120» и не находил на складе ничего.
 *
 * @param stored сколько лежало на складе ДО начисления
 * @param cap    вместимость склада по этому ресурсу
 */
export function expeditionLootLine(
  resource: string,
  amount: Decimal,
  stored: Decimal,
  cap: Decimal,
): string {
  const room = cap.sub(stored).max(0);
  const credited = amount.min(room);
  const lost = amount.sub(credited);
  const label = resourceLabel(resource);
  if (lost.lte(0)) return `${label}: +${formatNumber(amount)}`;
  if (credited.lte(0)) return `${label}: склад полон, ${formatNumber(amount)} не поместилось`;
  return `${label}: +${formatNumber(credited)} (не поместилось ${formatNumber(lost)})`;
}

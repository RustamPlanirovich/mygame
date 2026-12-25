import { clamp01, computeShipExpeditionDurationMs, computeShipRewardMultiplier, computeShipSteelBonusChance } from '../constants/ship';
import { computeStarChartAnomalyChance, computeStarChartDurationMultiplier } from '../constants/starChart';
import type { ShipState, StarChartState } from '../gameTypes';
import { D } from '../math/format';
import { describeGrantedReward, type SettledReward } from './rewardGrant';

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
 * Отчёт вылета. Детали матрицы — первыми: их приносит каждый вылет, а шестьдесят руды у развитой базы теряются на складе
 * в 79 000, и раздел казался бесполезным (bigplan 77). Чего склад не принял — кредитами, как у всех наград.
 */
export function expeditionReport(settled: SettledReward, blueprints: number, anomaly: boolean): string {
  const loot = describeGrantedReward({}, settled);
  return `${anomaly ? 'Аномалия! ' : ''}Детали матрицы: ${blueprints}.${loot ? ` ${loot}` : ''}`;
}

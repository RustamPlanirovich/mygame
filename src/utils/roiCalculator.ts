/**
 * ОКУПАЕМОСТЬ ЗДАНИЙ: за сколько вернётся цена ещё одного такого здания.
 *
 * Сама формула — в core/systems/payback.ts, общая с «Аналитиком» (bigplan 73). Здесь — только вид таблицы: одно
 * здание по паспорту первого уровня. Раньше доход умножался на число построенных, а цена бралась за одно — десятая
 * шахта «окупалась» вдесятеро быстрее (аудит 12.2026, п. 168).
 */

import type { Building } from '../core/gameTypes';
import { formatDuration, type BuildingROI, type ProfitabilityLevel } from '../core/gameTypes.analytics';
import { resourceLabel } from '../core/i18n/label';
import { D, formatNumber } from '../core/math/format';
import { buildingPayback, type Amounts } from '../core/systems/payback';
import { UI_COLOR, UI_EXTRA } from '../core/tuning/colorParams';

/** Ступени отдачи: какую долю своей цены здание возвращает за час, %. */
const RETURN_STEPS: readonly [min: number, level: ProfitabilityLevel][] = [
  [50, 'excellent'],
  [20, 'good'],
  [5, 'average'],
];

export function getProfitabilityLevel(hourlyReturn: number): ProfitabilityLevel {
  for (const [min, level] of RETURN_STEPS) if (hourlyReturn >= min) return level;
  return hourlyReturn > 0 ? 'poor' : 'negative';
}

/** Окупаемость здания или null, если выпуск ничего не стоит вовсе. `cost` — цена следующей копии, `full` — чем полон склад. */
export function calculateBuildingROI(building: Building, cost: Amounts, full: ReadonlySet<string>): BuildingROI | null {
  const payback = buildingPayback(building, cost, full);
  if (!payback.sellable) return null;
  const hourlyReturn = payback.cost.gt(0) ? payback.profit.mul(3600).div(payback.cost).mul(100).toNumber() : 0;

  return {
    buildingId: building.id,
    buildingName: building.name,
    count: building.count,
    totalCost: payback.cost,
    revenuePerSec: payback.revenue,
    inputCostPerSec: payback.input,
    netProfitPerSec: payback.profit,
    paybackSeconds: payback.seconds,
    hourlyReturn,
    profitability: getProfitabilityLevel(hourlyReturn),
    energyPerSec: D(building.energyConsumption ?? 0).add(building.consumption?.energy ?? 0),
    fullOutputs: payback.fullOutputs,
  };
}

/** «≈ +1.20 ₡/с» — что здание принесёт, если продавать выпуск; медленное — за час: «+0.00 ₡/с» не говорило ничего. */
export function incomeText({ netProfitPerSec: profit, revenuePerSec, fullOutputs }: BuildingROI): string {
  if (fullOutputs.length > 0 && revenuePerSec.lte(0)) return 'склад полон';
  const size = profit.abs();
  const slow = size.gt(0) && size.lt(0.01);
  return `≈ ${profit.lt(0) ? '−' : '+'}${formatNumber(slow ? size.mul(3600) : size)} ₡/${slow ? 'ч' : 'с'}`;
}

/** За сколько вернёт свою цену — предложением. */
export function paybackText({ paybackSeconds, fullOutputs }: BuildingROI): string {
  if (paybackSeconds !== null) return `Окупится за ${formatDuration(paybackSeconds)} по ценам рынка.`;
  return fullOutputs.length > 0
    ? `Склад уже полон: ${fullOutputs.map(resourceLabel).join(', ')}. Ещё одно такое пока ничего не принесёт.`
    : 'По ценам рынка не окупится: сырьё стоит дороже выпуска.';
}

/**
 * Виды зданий, которые стоят на поле или уже открыты (`isOpen`), — самые выгодные первыми. Таблица отвечает «что
 * поставить следующим», а завода, которого ещё нет ни одного, в ней не было (bigplan 77).
 */
export function calculateAllBuildingsROI(
  buildings: readonly Building[],
  costOf: (b: Building) => Amounts,
  full: ReadonlySet<string>,
  isOpen: (b: Building) => boolean = () => false,
): BuildingROI[] {
  return buildings
    .filter((b) => b.count > 0 || isOpen(b))
    .map((b) => calculateBuildingROI(b, costOf(b), full))
    .filter((roi): roi is BuildingROI => roi !== null)
    .sort((a, b) => b.hourlyReturn - a.hourlyReturn);
}

/** Цвет отдачи — ступени палитры, а не hex: цвета правит администратор. */
export function getROIColor(hourlyReturn: number): string {
  switch (getProfitabilityLevel(hourlyReturn)) {
    case 'excellent': return UI_COLOR.mint[400].get();
    case 'good': return UI_EXTRA.lime.get();
    case 'average': return UI_EXTRA.yellow.get();
    case 'poor': return UI_COLOR.amber[500].get();
    case 'negative': return UI_COLOR.rose[400].get();
  }
}

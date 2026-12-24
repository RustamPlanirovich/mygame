/**
 * ОКУПАЕМОСТЬ ЗДАНИЙ: за сколько вернётся цена ещё одного такого здания.
 *
 * Считается по паспорту одного здания первого уровня и базовым ценам рынка. Раньше доход
 * умножался на число построенных, а цена бралась за одно — десятая шахта «окупалась» вдесятеро
 * быстрее; цены жили своей таблицей и расходились с рынком, а цена в кредитах не учитывалась
 * вовсе (аудит 12.2026, п. 168).
 *
 * Энергия в деньги не переводится: на рынке её нет, и любая цена была бы выдумкой. Расход сети
 * идёт отдельной колонкой.
 */

import type Decimal from 'break_eternity.js';
import { MARKET_BASE_PRICES_BY_RESOURCE } from '../core/constants/market';
import type { Building, ResourceType } from '../core/gameTypes';
import type { BuildingROI, ProfitabilityLevel } from '../core/gameTypes.analytics';
import { D } from '../core/math/format';
import { UI_COLOR, UI_EXTRA } from '../core/tuning/colorParams';

/** Ступени отдачи: какую долю своей цены здание возвращает за час, %. */
const RETURN_STEPS: readonly [min: number, level: ProfitabilityLevel][] = [
  [50, 'excellent'],
  [20, 'good'],
  [5, 'average'],
];

/** Стоимость набора ресурсов в ₡; `priced` — нашлась ли цена хоть у одного. */
function worth(amounts: Partial<Record<ResourceType, Decimal>> | undefined): { value: Decimal; priced: boolean } {
  let value = D(0);
  let priced = false;
  for (const [res, amount] of Object.entries(amounts ?? {})) {
    const price = MARKET_BASE_PRICES_BY_RESOURCE[res as ResourceType];
    if (!price || !amount || amount.lte(0)) continue;
    value = value.add(amount.mul(price));
    priced = true;
  }
  return { value, priced };
}

export function getProfitabilityLevel(hourlyReturn: number): ProfitabilityLevel {
  for (const [min, level] of RETURN_STEPS) if (hourlyReturn >= min) return level;
  return hourlyReturn > 0 ? 'poor' : 'negative';
}

/** Окупаемость здания или null, если оно не выпускает ничего, что покупает рынок. */
export function calculateBuildingROI(building: Building): BuildingROI | null {
  const revenue = worth(building.production);
  if (!revenue.priced) return null;

  const totalCost = worth(building.baseCost).value.add(building.creditCost ?? 0);
  const inputCost = worth(building.consumption).value;
  const profit = revenue.value.sub(inputCost);
  const hourlyReturn = totalCost.gt(0) ? profit.mul(3600).div(totalCost).mul(100).toNumber() : 0;

  return {
    buildingId: building.id,
    buildingName: building.name,
    count: building.count,
    totalCost,
    revenuePerSec: revenue.value,
    inputCostPerSec: inputCost,
    netProfitPerSec: profit,
    paybackSeconds: profit.gt(0) ? totalCost.div(profit).toNumber() : null,
    hourlyReturn,
    profitability: getProfitabilityLevel(hourlyReturn),
    energyPerSec: D(building.energyConsumption ?? 0).add(building.consumption?.energy ?? 0),
  };
}

/** Виды зданий, которые стоят на поле, — самые выгодные первыми. */
export function calculateAllBuildingsROI(buildings: readonly Building[]): BuildingROI[] {
  return buildings
    .filter((b) => b.count > 0)
    .map(calculateBuildingROI)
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

export function getProfitabilityIcon(level: ProfitabilityLevel): string {
  switch (level) {
    case 'excellent': return '🚀';
    case 'good': return '✅';
    case 'average': return '📊';
    case 'poor': return '⚠️';
    case 'negative': return '❌';
  }
}

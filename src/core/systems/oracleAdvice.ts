/**
 * АНАЛИТИК: КАКОЕ ЗДАНИЕ ОКУПИТСЯ БЫСТРЕЕ ВСЕХ (подпрограмма `oracle`, bigplan 56)
 *
 * Раньше расчёт жил прямо в тике и перебирал ВЕСЬ каталог: Аналитик советовал здание за
 * неизученной технологией, за непокупанным чертежом, из вкладки, которой в первом забеге
 * ещё нет, и добытчик, которому негде встать. Совет «постройте то, что построить нельзя»
 * хуже молчания — игрок идёт искать здание и не находит его.
 *
 * Поэтому кандидат проходит те же замки, что строка панели «Строительство» (BuildPanel:
 * isBuildingPanelVisible, isBuildCategoryOpen, canPlaceOnGrid, gateOf, чертёж), и ещё один,
 * которого у панели нет: добытчику нужна свободная невыработанная клетка его жилы на базе.
 * Панель показывает добытчик всегда — игрок может выбрать клетку сам, — а Аналитик советует
 * то, что можно поставить прямо сейчас.
 *
 * Окупаемость — в секундах: цена следующей постройки, переведённая в ⚡ по ценам биржи,
 * делённая на чистую выработку в ⚡/с. Ресурс без цены (не торгуется) не входит ни в цену,
 * ни в выработку.
 *
 * Пассивное потребление (`energyConsumption`) сознательно НЕ вычитается. По ценам биржи сырьё
 * стоит дёшево (руда — 2 ⚡), и с вычетом каждый добытчик первой главы уходил в минус:
 * Авто-Майнер даёт 0.6 руды/с = 1.2 ⚡/с, а ест 1.8 ⚡/с. Аналитик молчал бы всю главу, хотя руда
 * нужна как вход заводов, а не на продажу. Расчёт — подсказка «что строить», а не бухгалтерия.
 */

import type Decimal from 'break_eternity.js';
import type { Building, DepositType, GridCoord, ResearchState } from '../gameTypes';
import { isBuildingUnlocked } from '../constants/technologies';
import { isBuildCategoryOpen, type ScenarioGate } from '../constants/chapters';
import { isBuildingBlueprintOwned, type BlueprintEvidence } from '../constants/blueprints';
import { buildingCategory, isBuildingPanelVisible } from '../constants/buildCategories';
import { isCultureBuilding, isCultureBuildingAvailable } from '../constants/cultureBuildings';
import type { CultureBuildingType } from '../gameTypes.culture';
import { canPlaceOnGrid } from './defensePlacement';
import { BUILDING_DEPOSIT_REQUIREMENT, isDepositExhausted, type DepositReserves } from './deposits';

/** Совет Аналитика: что строить и через сколько секунд оно вернёт свою цену. */
export interface OracleAdvice {
  buildingId: string;
  roiSeconds: number;
}

/** Всё, от чего зависит «можно ли это здание поставить на базе прямо сейчас». */
export interface OracleGate {
  prestigeCount: number;
  scenario: ScenarioGate;
  technologies: ResearchState['technologies'];
  cultureLevel: number;
  blueprints: BlueprintEvidence;
  /** Жилы, у которых на базе есть свободная невыработанная клетка (freeDepositTypes). */
  freeDeposits: ReadonlySet<DepositType>;
}

/**
 * Какие жилы на базе ещё есть куда ставить добытчик: клетка свободна, не база и не выработана.
 * Считается один раз на запуск, а не на каждое здание каталога.
 */
export function freeDepositTypes(grid: {
  tiles: Record<string, string>;
  deposits?: Record<string, DepositType>;
  depositReserves?: DepositReserves;
  basePos?: GridCoord | null;
}): Set<DepositType> {
  const free = new Set<DepositType>();
  const baseKey = grid.basePos ? `${grid.basePos.x},${grid.basePos.y}` : null;
  for (const [key, deposit] of Object.entries(grid.deposits ?? {})) {
    if (free.has(deposit)) continue;
    if (key === baseKey || grid.tiles[key]) continue;
    if (isDepositExhausted(grid.depositReserves, key)) continue;
    free.add(deposit);
  }
  return free;
}

/** Можно ли поставить здание на базе прямо сейчас — те же замки, что у строки «Строительства». */
export function isOracleCandidate(b: Building, gate: OracleGate): boolean {
  if (!isBuildingPanelVisible(b, gate.prestigeCount)) return false;
  if (!isBuildCategoryOpen(buildingCategory(b), gate.prestigeCount, gate.scenario)) return false;
  // Совет — про базу: оборону платформы на ней ставить нельзя.
  if (!canPlaceOnGrid(b.id, 'base')) return false;
  if (!isBuildingUnlocked(b.id, gate.technologies)) return false;
  if (isCultureBuilding(b.id) && !isCultureBuildingAvailable(b.id as CultureBuildingType, gate.cultureLevel)) {
    return false;
  }
  if (!isBuildingBlueprintOwned(b.id, gate.blueprints)) return false;
  const deposit = BUILDING_DEPOSIT_REQUIREMENT[b.id];
  if (deposit && !gate.freeDeposits.has(deposit)) return false;
  return true;
}

/**
 * Энергия пропадает: накопитель полон, а баланс всё равно в плюсе. Новая станция в эту минуту не
 * даёт ничего, а Аналитик оценивал её выработку по цене и советовал бензиновую станцию базе, где
 * «излишек теряется» (bigplan 71).
 */
export function energyIsWasted(stock: { amount: Decimal; max: Decimal }, net: Decimal): boolean {
  return stock.max.gt(0) && stock.amount.gte(stock.max.mul(0.99)) && net.gt(0);
}

/**
 * Здание с самой быстрой окупаемостью среди кандидатов; null — ни одно не окупается.
 *
 * `priceOf` переводит единицу ресурса в ⚡ (для самой энергии — 1) и возвращает null для
 * ресурса без цены. Здание, у которого чистая выработка не положительна или цена в ⚡ нулевая,
 * пропускается: окупаемость у него бесконечна или не определена.
 *
 * `energyWasted` — лишняя энергия ничего не стоит: ни выработанная, ни съеденная заводом. В цене
 * постройки она остаётся: эту энергию отдают из накопителя.
 */
export function pickFastestPayback(
  buildings: readonly Building[],
  isCandidate: (b: Building) => boolean,
  costOf: (b: Building) => Partial<Record<string, Decimal>>,
  priceOf: (resource: string) => Decimal | null,
  energyWasted = false,
): OracleAdvice | null {
  const inEnergy = (amounts: Partial<Record<string, Decimal>> | undefined, isFlow = false): number => {
    let sum = 0;
    for (const [res, amount] of Object.entries(amounts ?? {})) {
      if (isFlow && energyWasted && res === 'energy') continue;
      const price = priceOf(res);
      if (price && amount) sum += price.mul(amount).toNumber();
    }
    return sum;
  };

  let best: OracleAdvice | null = null;
  for (const b of buildings) {
    if (!isCandidate(b)) continue;
    const cost = inEnergy(costOf(b));
    const valuePerSec = inEnergy(b.production, true) - inEnergy(b.consumption, true);
    if (!(valuePerSec > 0) || !(cost > 0)) continue;
    const roiSeconds = cost / valuePerSec;
    if (!Number.isFinite(roiSeconds)) continue;
    if (!best || roiSeconds < best.roiSeconds) best = { buildingId: b.id, roiSeconds };
  }
  return best;
}

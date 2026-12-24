/**
 * АНАЛИТИК: КАКОЕ ЗДАНИЕ ОКУПИТСЯ БЫСТРЕЕ ВСЕХ (подпрограмма `oracle`, bigplan 56)
 *
 * Раньше расчёт жил прямо в тике и перебирал ВЕСЬ каталог: Аналитик советовал здание за
 * неизученной технологией, за непокупанным чертежом, из вкладки, которой в первом забеге
 * ещё нет, и добытчик, которому негде встать. Совет «постройте то, что построить нельзя»
 * хуже молчания — игрок идёт искать здание и не находит его.
 *
 * Поэтому кандидат проходит те же замки, что строка панели «Строительство» (buildingAccess.ts), и ещё один,
 * которого у панели нет: добытчику нужна свободная невыработанная клетка его жилы на базе.
 * Панель показывает добытчик всегда — игрок может выбрать клетку сам, — а Аналитик советует
 * то, что можно поставить прямо сейчас.
 *
 * Сама окупаемость считается в payback.ts — той же формулой, что вкладка «Окупаемость» в «Аналитике».
 */

import type { Building, DepositType, GridCoord } from '../gameTypes';
import { isBuildingOpen, type BuildingGate } from './buildingAccess';
import { canPlaceOnGrid } from './defensePlacement';
import { BUILDING_DEPOSIT_REQUIREMENT, isDepositExhausted, type DepositReserves } from './deposits';
import { buildingPayback, type Amounts } from './payback';

/** Совет Аналитика: что строить и через сколько секунд оно вернёт свою цену. */
export interface OracleAdvice {
  buildingId: string;
  roiSeconds: number;
}

/** Всё, от чего зависит «можно ли это здание поставить на базе прямо сейчас». */
export interface OracleGate extends BuildingGate {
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
  // Совет — про базу: оборону платформы на ней ставить нельзя.
  if (!canPlaceOnGrid(b.id, 'base') || !isBuildingOpen(b, gate)) return false;
  const deposit = BUILDING_DEPOSIT_REQUIREMENT[b.id];
  if (deposit && !gate.freeDeposits.has(deposit)) return false;
  return true;
}

/**
 * Здание с самой быстрой окупаемостью среди кандидатов; null — ни одно не окупается.
 *
 * `costOf` — цена следующей копии, вместе с `credits`; `full` — чем полон склад базы (`fullResources`):
 * Аналитик советовал экстрактор льда при полном складе льда, где шесть таких уже стояли без дела (bigplan 73).
 */
export function pickFastestPayback(
  buildings: readonly Building[],
  isCandidate: (b: Building) => boolean,
  costOf: (b: Building) => Amounts,
  full: ReadonlySet<string>,
): OracleAdvice | null {
  let best: OracleAdvice | null = null;
  for (const b of buildings) {
    if (!isCandidate(b)) continue;
    const { seconds } = buildingPayback(b, costOf(b), full);
    if (seconds !== null && (!best || seconds < best.roiSeconds)) best = { buildingId: b.id, roiSeconds: seconds };
  }
  return best;
}

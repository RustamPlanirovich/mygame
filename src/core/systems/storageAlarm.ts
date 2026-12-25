/**
 * КОГДА СКЛАД ПОЛОН — одно правило на шапку, «Склад» и «Цепочки» (bigplan 71, 73).
 *
 * Энергия сюда не входит: накопитель при запасе хода полон всегда — это норма, а не простой. Плашка
 * «СКЛАД ПОЛОН» из-за него горела у каждой здоровой базы, и настоящий полный склад в ней не замечали.
 *
 * Порог был двойной: плашка загоралась с 95 %, а «Цепочки» считали с 99 %. При 1455 из 1500 шапка
 * уже писала «выпуск простаивает», хотя место ещё было и заводы работали (bigplan 73).
 */

import type Decimal from 'break_eternity.js';
import type { Building, ResourceType } from '../gameTypes';

/** С этой доли выпуск уже режется: последнюю крошку то отъедает расход, то доливает добытчик. */
export const STOCK_FULL_RATIO = 0.99;

/** Склад полон: класть больше некуда, и те, кто делает этот ресурс, стоят. */
export const isStorageFull = (stock: { amount: Decimal; max: Decimal }): boolean =>
  stock.max.gt(0) && stock.amount.gte(stock.max.mul(STOCK_FULL_RATIO));

/** Ресурсы, которым больше некуда складываться. */
export function fullStorages(
  resources: Partial<Record<ResourceType, { amount: Decimal; max: Decimal }>>,
): ResourceType[] {
  return (Object.keys(resources) as ResourceType[]).filter((key) => {
    const r = resources[key];
    return key !== 'energy' && r !== undefined && isStorageFull(r);
  });
}

/**
 * Что делают стоящие здания. Плашка пишет «выпуск простаивает», а у новичка она горела из-за стартового
 * урана, которого никто не добывает: места нет — и терять нечего (bigplan 77).
 */
export function madeByBuildings(
  tiles: Record<string, string>,
  buildings: readonly Pick<Building, 'id' | 'production'>[],
): Set<ResourceType> {
  const placed = new Set(Object.values(tiles));
  return new Set(
    buildings.filter((b) => placed.has(b.id)).flatMap((b) => Object.keys(b.production ?? {}) as ResourceType[]),
  );
}

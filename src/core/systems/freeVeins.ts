/**
 * КУДА ЕЩЁ МОЖНО ПОСТАВИТЬ ДОБЫТЧИК (bigplan 77).
 *
 * Каталог давал взять газовую скважину и звал нажать жилу, которой на поле уже не было, а титановую шахту — на планете
 * без титана. Счёт свободных жил один на всех, кто о них говорит: каталог, здание в руке, «Окупаемость», «Планы» и
 * советы. Сетка — любая: у базы и у платформы жилы свои.
 */
import type { DepositType, GridCoord } from '../gameTypes';
import { depositLabel } from '../i18n/label';
import { isDepositExhausted, requiredDepositForBuilding, type DepositReserves } from './deposits';

export interface VeinGrid {
  tiles: Record<string, string>;
  deposits?: Record<string, DepositType>;
  depositReserves?: DepositReserves;
  basePos?: GridCoord | null;
}

/** Сколько свободных невыработанных жил каждого вида; вида нет в карте — ставить некуда. */
export function freeVeins(grid: VeinGrid): Map<DepositType, number> {
  const free = new Map<DepositType, number>();
  const baseKey = grid.basePos ? `${grid.basePos.x},${grid.basePos.y}` : null;
  for (const [key, deposit] of Object.entries(grid.deposits ?? {})) {
    if (key === baseKey || grid.tiles[key] || isDepositExhausted(grid.depositReserves, key)) continue;
    free.set(deposit, (free.get(deposit) ?? 0) + 1);
  }
  return free;
}

/** Есть ли куда поставить добытчик: `taken` — все его жилы заняты или выработаны, `absent` — таких здесь не бывает. */
export interface VeinPlace {
  deposit: DepositType;
  free: number;
  state: 'free' | 'taken' | 'absent';
}

/** null — здание ставится без жилы. */
export function veinPlaceOf(
  buildingId: string,
  free: ReadonlyMap<DepositType, number>,
  deposits: Record<string, DepositType> | undefined,
): VeinPlace | null {
  const deposit = requiredDepositForBuilding(buildingId);
  if (!deposit) return null;
  const count = free.get(deposit) ?? 0;
  if (count > 0) return { deposit, free: count, state: 'free' };
  return { deposit, free: 0, state: Object.values(deposits ?? {}).includes(deposit) ? 'taken' : 'absent' };
}

/** Почему добытчик ставить некуда; null — место есть. */
export function noVeinText(place: VeinPlace | null, grid: 'base' | 'platform'): string | null {
  if (!place || place.state === 'free') return null;
  const name = `«${depositLabel(place.deposit)}»`;
  if (place.state === 'taken') return `свободных жил ${name} нет`;
  return `на этой ${grid === 'base' ? 'планете' : 'платформе'} нет жилы ${name}`;
}

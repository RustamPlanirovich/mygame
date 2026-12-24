import type { Building, DepositType, GridState } from '../gameTypes';
import { hexDistance } from '../math/hexGeometry';
import { getBasePos } from './baseGrid';
import { isDepositExhausted } from './deposits';

/**
 * КУДА ВЕСТИ КАРТУ ПО «ПОКАЗАТЬ ГДЕ» (bigplan 71): свободная клетка с нужной жилой, где добытчик
 * сразу заработает. Кнопка открывала каталог, а искать на поле руду рядом с генератором новичок
 * оставался сам — на телефоне ещё и под этим же каталогом.
 *
 * Сначала клетки под питанием, из них — ближайшая к базе. Питания нигде нет — просто ближайшая.
 */
export function findDepositSpot(
  grid: Pick<GridState, 'tiles' | 'deposits' | 'depositReserves' | 'width' | 'height' | 'basePos'>,
  deposit: DepositType,
  buildings: readonly Pick<Building, 'id' | 'powerGridRadius'>[],
): { x: number; y: number } | null {
  const base = getBasePos(grid);
  const radiusOf = new Map(buildings.map((b) => [b.id, b.powerGridRadius ?? 0]));
  const at = (key: string) => {
    const [x, y] = key.split(',').map(Number);
    return { x, y };
  };
  const sources = Object.entries(grid.tiles)
    .map(([key, id]) => ({ ...at(key), radius: radiusOf.get(id) ?? 0 }))
    .filter((source) => source.radius > 0);

  let best: { x: number; y: number; powered: boolean; distance: number } | null = null;
  for (const [key, type] of Object.entries(grid.deposits ?? {})) {
    if (type !== deposit || grid.tiles[key] || isDepositExhausted(grid.depositReserves, key)) continue;
    const { x, y } = at(key);
    if (x === base.x && y === base.y) continue;
    const powered = sources.some((s) => hexDistance(s.x, s.y, x, y) <= s.radius);
    const distance = hexDistance(base.x, base.y, x, y);
    if (!best || (powered !== best.powered ? powered : distance < best.distance)) best = { x, y, powered, distance };
  }
  return best && { x: best.x, y: best.y };
}

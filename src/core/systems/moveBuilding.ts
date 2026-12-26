/**
 * ПЕРЕСТАВИТЬ ЗДАНИЕ на другую клетку той же сетки (bigplan 80).
 *
 * Раньше ошибка в один ряд стоила сноса: четверти постройки, половины улучшений и всех уровней — и расстановка, ради
 * которой есть соседство и районы, окупалась только с чистого листа. Теперь здание переезжает целиком, вместе с уровнем
 * и настройками, за долю цены постройки.
 *
 * ДОБЫТЧИКА НЕ ПЕРЕСТАВИТЬ. Жила кончается, и её конец — расход, на котором держится добыча: руина возвращает 25–50 %
 * вложенного. Шахта, уезжающая за минуту до этого на соседнюю жилу со всеми уровнями, отменила бы его вовсе.
 *
 * Что клетка помнит о здании — `moveTile` в activeGrid.ts; ставит и спрашивает — features/placement.ts.
 */
import Decimal from 'break_eternity.js';
import type { Building, GridCoord, GridState, ResourceType } from '../gameTypes';
import { balanceNumber } from '../tuning/balance';
import type { Price } from './baseStock';
import { requiredDepositForBuilding } from './deposits';
import { scanGrid } from './gridScan';

export const MOVE_COST_RATE = balanceNumber({
  key: 'construction.move_cost_rate',
  group: 'Стройка',
  section: 'Перестановка',
  label: 'Цена перестановки здания',
  hint: 'Доля цены постройки: 0.25 — четверть, столько же теряют при сносе. Уровень остаётся. 0 — бесплатно',
  default: 0.25,
  min: 0,
  max: 1,
  step: 0.01,
});

/** Есть ли у здания перестановка вообще: по этому показывают кнопку. */
export const isMovable = (buildingId: string): boolean => requiredDepositForBuilding(buildingId) === null;

/** Почему здание с этой клетки сейчас не взять; null — можно. */
export function moveBlock(grid: Pick<GridState, 'tiles' | 'tileJobs'>, key: string, name: string): string | null {
  const buildingId = grid.tiles[key];
  if (!buildingId) return 'Переставлять нечего: на клетке ничего не стоит.';
  if (!isMovable(buildingId)) return `«${name}» держится за свою жилу. Разберите и поставьте на другую.`;
  if (grid.tileJobs?.[key]) return 'На клетке идёт работа. Дождитесь её конца или отмените.';
  return null;
}

/**
 * Цена перестановки: доля от последней копии — той же, по которой считает снос, — и от уплаченных за клетку кредитов.
 * У здания, за которое кредитов не платили, их не берут: иначе переезд стоил бы дороже сноса.
 */
export function movePrice(
  building: Building,
  /** Сколько копий ещё строится: в счётчике они есть, а цена готовой от них не зависит. */
  unfinished: number,
  calculateCost: (building: Building) => Partial<Record<ResourceType, Decimal>>,
  paidCredits: string | undefined,
): Price {
  const rate = MOVE_COST_RATE.get();
  const price: Price = {};
  if (rate <= 0) return price;
  const cost = calculateCost({ ...building, count: Math.max(0, building.count - unfinished - 1) });
  for (const [res, amount] of Object.entries(cost)) {
    if (amount?.gt(0)) price[res as ResourceType] = amount.mul(rate).ceil();
  }
  if (paidCredits) price.credits = new Decimal(paidCredits).mul(rate).ceil();
  return price;
}

/** Сколько зданий останется без тока, если станция уедет: сами они об этом скажут, но уже стоя. */
export function cutOffByMove(
  grid: Pick<GridState, 'tiles' | 'tileDisabled' | 'width' | 'height'>,
  buildings: readonly Building[],
  from: GridCoord,
  to: GridCoord,
): number {
  const [fromKey, toKey] = [`${from.x},${from.y}`, `${to.x},${to.y}`];
  const { [fromKey]: moved, ...rest } = grid.tiles;
  const buildingsById = new Map(buildings.map((b) => [b.id, b]));
  if (!buildingsById.get(moved)?.powerGridRadius || grid.tileDisabled?.[fromKey]) return 0;
  const scan = (tiles: Record<string, string>) => scanGrid({ ...grid, tiles, buildingsById, tileDisabled: grid.tileDisabled ?? {} });
  const [before, after] = [scan(grid.tiles), scan({ ...rest, [toKey]: moved })];
  return Object.entries(rest).filter(([key, id]) => {
    const def = buildingsById.get(id);
    if (!def?.consumption?.energy || def.powerGridRadius) return false;
    const [x, y] = key.split(',').map(Number);
    return before.isPowered(x, y) && !after.isPowered(x, y);
  }).length;
}

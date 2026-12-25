import type { GridState } from '../gameTypes';
import { MAX_BUILDING_LEVEL } from './upgradePlan';

const MODULES: ReadonlySet<string> = new Set(['warehouse_mk1', 'advanced_warehouse_mk1']);

/** Склады поля, которым ещё есть куда расти: «Склад полон» предлагал только новый модуль, а уровень старому дешевле (bigplan 77). */
export const upgradableStorages = ({
  tiles,
  tileLevels,
  tileJobs,
}: Pick<GridState, 'tiles' | 'tileLevels' | 'tileJobs'>): string[] =>
  Object.keys(tiles).filter(
    (key) => MODULES.has(tiles[key]) && !tileJobs?.[key] && (tileLevels?.[key] ?? 1) < MAX_BUILDING_LEVEL,
  );

/**
 * АКТИВНАЯ СЕТКА (аудит 12.2026, п. 49).
 *
 * Игрок смотрит либо на главную базу, либо на платформу, и любое действие по клетке касается
 * той сетки, которую он видит. Раньше каждое действие решало это само, и половина забывала:
 * снос, отмена и выключение с открытой платформы молча били по клетке базы с теми же
 * координатами. Поэтому выбор сетки и запись в неё живут здесь, а не в каждом действии.
 *
 * Склад у действий общий и всегда базовый: стройка и улучшения на платформе оплачиваются с
 * базы, поэтому `patchActiveGrid` принимает буферы базы отдельно от правок самой сетки.
 */

import type { GameState, GridState } from '../gameTypes';

type GridHolder = Pick<GameState, 'grid' | 'galaxies'>;

export interface ActiveGridTarget {
  kind: 'base' | 'platform';
  grid: GridState;
  /** Место платформы в `galaxies.platforms`; −1 у базы. */
  platformIndex: number;
}

/**
 * Сетка, на которую сейчас смотрит игрок.
 *
 * Ссылка на исчезнувшую платформу читается как «открыта база»: так же её рисует карта. Раньше
 * действия в этом случае молча отказывали, и строить нельзя было до перезагрузки (п. 146).
 */
export function activeGridOf(state: GridHolder): ActiveGridTarget {
  const id = state.galaxies.activePlatformId;
  const platformIndex = id ? state.galaxies.platforms.findIndex((p) => p.id === id) : -1;
  if (platformIndex === -1) return { kind: 'base', grid: state.grid, platformIndex };
  return { kind: 'platform', grid: state.galaxies.platforms[platformIndex].grid, platformIndex };
}

/** Записать правку в активную сетку; `baseBuffers` — склад базы после оплаты или возврата. */
export function patchActiveGrid(
  state: GridHolder,
  target: ActiveGridTarget,
  patch: Partial<GridState>,
  baseBuffers: GridState['buffers'] = state.grid.buffers,
): Partial<GridHolder> {
  if (target.kind === 'base') {
    return { grid: { ...state.grid, ...patch, buffers: baseBuffers } };
  }

  const platforms = [...state.galaxies.platforms];
  const platform = platforms[target.platformIndex];
  platforms[target.platformIndex] = { ...platform, grid: { ...platform.grid, ...patch } };
  return {
    galaxies: { ...state.galaxies, platforms },
    ...(baseBuffers !== state.grid.buffers ? { grid: { ...state.grid, buffers: baseBuffers } } : {}),
  };
}

/** Всё, что сетка помнит о здании на клетке. Жила и её остаток сюда не входят: они остаются. */
const TILE_MAPS = [
  'tiles',
  'tileLevels',
  'tileEvolutionLevels',
  'tileDisabled',
  'tileJobs',
  'tilePaidCredits',
  'tileUpgradeCredits',
  'tileSettings',
  'marketPolicy',
] as const;

/**
 * Забыть здание на клетках (п. 67).
 *
 * Режим, правила автоматизации, автопродажа и торговая политика прежнего здания оставались на
 * клетке, и новое здание приезжало уже настроенным: например, сразу само себя выключало.
 * Карта без этих клеток возвращается прежней ссылкой — на ссылках держится кэш ставок.
 */
export function clearTiles(grid: GridState, keys: readonly string[]): Partial<GridState> {
  const patch: Record<string, unknown> = {};
  for (const name of TILE_MAPS) {
    const map = grid[name] as Record<string, unknown> | undefined;
    if (!map || !keys.some((k) => k in map)) continue;
    const next = { ...map };
    for (const k of keys) delete next[k];
    patch[name] = next;
  }
  return patch as Partial<GridState>;
}

/** Перенести всё, что клетка помнит о здании, на другую (bigplan 80). Жила и её остаток, наоборот, остаются на месте. */
export function moveTile(grid: GridState, from: string, to: string): Partial<GridState> {
  const patch: Record<string, unknown> = {};
  for (const name of TILE_MAPS) {
    const map = grid[name] as Record<string, unknown> | undefined;
    if (!map || !(from in map || to in map)) continue;
    const { [from]: moved, [to]: _stale, ...rest } = map;
    if (from in map) {
      // Настройки помнят свою клетку и внутри себя.
      rest[to] = name === 'tileSettings' ? { ...(moved as object), tileKey: to } : moved;
    }
    patch[name] = rest;
  }
  return patch as Partial<GridState>;
}

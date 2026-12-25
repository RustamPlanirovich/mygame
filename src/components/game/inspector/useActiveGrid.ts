/**
 * Сетка, которую сейчас смотрит инспектор: главная база или активная платформа.
 *
 * Вынесено из TileInspector как есть. Каждое поле — отдельный селектор, а не один селектор,
 * собирающий объект: новый объект на каждый вызов перерисовывал бы инспектор на каждом тике
 * даже без изменений. activePlatform ищется ВНУТРИ селектора, иначе смена платформы не
 * будила бы подписку.
 */

import { useMemo } from 'react';
import { useGameStore } from '../../../features/gameStore';
import type { GameState, GridState, PlatformTileState } from '../../../core/gameTypes';

/** Активная сетка (платформы или базы), либо null — тогда берётся s.grid. */
function platformGrid(s: GameState): GridState | null {
  const platformId = s.galaxies.activePlatformId;
  if (!platformId) return null;
  return s.galaxies.platforms.find((p) => p.id === platformId)?.grid ?? null;
}

export interface ActiveGrid {
  selected: GridState['selected'];
  tiles: GridState['tiles'];
  deposits: GridState['deposits'];
  depositReserves: GridState['depositReserves'];
  buffers: GridState['buffers'];
  tileLevels: NonNullable<GridState['tileLevels']>;
  tileEvolutionLevels: NonNullable<GridState['tileEvolutionLevels']>;
  tileDisabled: NonNullable<GridState['tileDisabled']>;
  tileJobs: GridState['tileJobs'];
  marketPolicy: NonNullable<GridState['marketPolicy']>;
  selectedBuildId: GridState['selectedBuildId'];
  /** Закреплённая клетка базы. Без неё после «Расширить поле» карточка базы открывалась на центре поля (bigplan 77). */
  basePos: GridState['basePos'];
  /** Режимы и правила клеток. У платформы их нет — там всегда пусто. */
  tileSettings: NonNullable<GridState['tileSettings']>;
  width: number;
  height: number;
}

const EMPTY = {};

export function useActiveGrid(): {
  grid: ActiveGrid;
  /** id активной платформы; null — смотрим главную базу. */
  platformId: string | null;
  /**
   * Состояние клетки на платформе (bigplan.md, пункт 45). У платформы нет ни зон
   * энергопокрытия, ни автоматической логистики между клетками, поэтому подсказки базы
   * («вне зоны энергопокрытия», «ресурсы доставляются автоматически») для неё — враньё.
   * Причину простоя считает тик, здесь мы её только называем.
   */
  platformTileState: PlatformTileState | null;
} {
  const platformId = useGameStore((s) => s.galaxies.activePlatformId ?? null);
  const selected = useGameStore((s) => (platformGrid(s) ?? s.grid).selected);
  const tiles = useGameStore((s) => (platformGrid(s) ?? s.grid).tiles);
  const deposits = useGameStore((s) => (platformGrid(s) ?? s.grid).deposits);
  // Остатки жил (bigplan.md, пункт 38). У платформ своих запасов нет: там добыча автономная.
  const depositReserves = useGameStore((s) => (platformGrid(s) ?? s.grid).depositReserves);
  const buffers = useGameStore((s) => (platformGrid(s) ?? s.grid).buffers);
  const platformTileState = useGameStore((s) => {
    const id = s.galaxies.activePlatformId;
    if (!id) return null;
    const platform = s.galaxies.platforms.find((p) => p.id === id);
    if (!platform?.grid.selected) return null;
    const key = `${platform.grid.selected.x},${platform.grid.selected.y}`;
    return platform.status?.tileStates[key] ?? null;
  });
  /*
   * Поля ниже в старых сейвах платформ могут отсутствовать, поэтому подставляется общий
   * пустой объект — именно ОБЩИЙ: литерал `{}` в селекторе давал бы новую ссылку на каждый
   * вызов, и zustand считал бы, что значение изменилось.
   */
  const tileLevels = useGameStore((s) => (platformGrid(s) ?? s.grid).tileLevels ?? EMPTY);
  const tileEvolutionLevels = useGameStore((s) => (platformGrid(s) ?? s.grid).tileEvolutionLevels ?? EMPTY);
  const tileDisabled = useGameStore((s) => (platformGrid(s) ?? s.grid).tileDisabled ?? EMPTY);
  // Незавершённые стройки/улучшения активной сетки (на платформе — своя очередь).
  const tileJobs = useGameStore((s) => (platformGrid(s) ?? s.grid).tileJobs);
  const marketPolicy = useGameStore((s) => (platformGrid(s) ?? s.grid).marketPolicy ?? EMPTY);
  const selectedBuildId = useGameStore((s) => (platformGrid(s) ?? s.grid).selectedBuildId);
  const basePos = useGameStore((s) => (platformGrid(s) ?? s.grid).basePos);
  // Без режима клетки карточка считала выпуск паспортным: «Форсаж» был включён, а число не менялось (bigplan 77).
  const tileSettings = useGameStore((s) => (platformGrid(s) ? EMPTY : (s.grid.tileSettings ?? EMPTY)));
  const width = useGameStore((s) => (platformGrid(s) ?? s.grid).width);
  const height = useGameStore((s) => (platformGrid(s) ?? s.grid).height);

  // Собираем grid обратно для совместимости с остальным кодом
  const grid = useMemo<ActiveGrid>(
    () => ({
      selected,
      tiles,
      deposits,
      depositReserves,
      buffers,
      tileLevels,
      tileEvolutionLevels,
      tileDisabled,
      tileJobs,
      marketPolicy,
      selectedBuildId,
      basePos,
      tileSettings,
      width,
      height,
    }),
    [selected, tiles, deposits, depositReserves, buffers, tileLevels, tileEvolutionLevels, tileDisabled, tileJobs, marketPolicy, selectedBuildId, basePos, tileSettings, width, height],
  );

  return { grid, platformId, platformTileState };
}

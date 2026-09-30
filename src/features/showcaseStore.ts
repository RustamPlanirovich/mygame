import { create } from 'zustand';
import type { DepositType, GridCoord } from '../core/gameTypes';
import { BUILDING_EVOLUTIONS } from '../core/constants/buildingEvolutions';
import { DEPOSIT_PROFILES } from '../core/systems/deposits';
import {
  buildShowcaseGrid,
  type ShowcaseDefenseMode,
  type ShowcaseGrid,
  type ShowcaseStatus,
} from '../core/showcase/showcaseGrid';
import { useGameStore } from './gameStore';
import { useUiStore } from './uiStore';
import { subscribeTuning } from '../core/tuning/tuning';

/**
 * ВИТРИНА КАРТЫ ДЛЯ АДМИНИСТРАТОРА (bigplan 47).
 *
 * Отдельный стор, а не поле GameState, намеренно: витрина — только вид. В сейв она не
 * попадает, автосейв и тик её не видят, и выход из неё возвращает ровно ту базу, что была.
 * Что и как стоит на витрине, решает чистый core/showcase/showcaseGrid.ts.
 */
interface ShowcaseState {
  active: boolean;
  grid: ShowcaseGrid | null;
  /** В каком состоянии показать весь каталог зданий. */
  catalogStatus: ShowcaseStatus;
  defense: ShowcaseDefenseMode;
  /** Клетка, которую админ ткнул: плашка показывает, что на ней. */
  selected: GridCoord | null;

  open: () => void;
  close: () => void;
  setCatalogStatus: (status: ShowcaseStatus) => void;
  setDefense: (mode: ShowcaseDefenseMode) => void;
  select: (pos: GridCoord | null) => void;
}

/*
 * Каталог берётся снимком в момент сборки, а не подпиской: массив зданий в gameStore
 * пересобирается вместе со счётчиками, и витрина перестраивалась бы на каждом тике, хотя
 * набор id за сессию не меняется.
 */
function build(catalogStatus: ShowcaseStatus): ShowcaseGrid {
  return buildShowcaseGrid({
    buildings: useGameStore.getState().buildings,
    // Record по DepositType исчерпывающий: новый тип жилы без профиля не скомпилируется.
    deposits: Object.keys(DEPOSIT_PROFILES) as DepositType[],
    catalogStatus,
    evolutionIds: Object.keys(BUILDING_EVOLUTIONS),
    now: Date.now(),
  });
}

export const useShowcaseStore = create<ShowcaseState>((set, get) => ({
  active: false,
  grid: null,
  catalogStatus: 'normal',
  defense: 'calm',
  selected: null,

  open: () => {
    // Массовое выделение относится к клеткам базы: на витрине оно рисовалось бы по чужим ключам.
    useUiStore.getState().clearSelectedTiles();
    set({ active: true, grid: build(get().catalogStatus), selected: null });
  },

  close: () => set({ active: false, grid: null, selected: null }),

  setCatalogStatus: (catalogStatus) =>
    set((s) => ({ catalogStatus, grid: s.active ? build(catalogStatus) : s.grid })),

  setDefense: (defense) => set({ defense }),

  select: (selected) => set({ selected }),
}));

/*
 * Правка каталога или жил в редакторе, пока витрина открыта, пересобирает её: витрина и есть
 * место, где администратор смотрит на результат своей правки, и снимок «до» там бесполезен.
 * Подписка gameStore зарегистрирована раньше (этот модуль его импортирует), поэтому к этому
 * моменту здания в состоянии уже пересобраны.
 */
subscribeTuning(() => {
  const s = useShowcaseStore.getState();
  if (s.active) useShowcaseStore.setState({ grid: build(s.catalogStatus) });
});

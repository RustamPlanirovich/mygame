/**
 * ПОСТАВИТЬ ЗДАНИЕ — ОДНА ДОРОГА ДЛЯ КАРТЫ И КАТАЛОГА (bigplan 71, А5).
 *
 * Клик по карте спрашивал «вне энергосети, работать не будет — всё равно?», а клик по строке каталога при
 * выбранной клетке ставил молча. После «Отмены» клетка оставалась выбранной, и следующий щелчок по
 * каталогу строил на ней же — ровно то, от чего игрок отказался.
 */
import { checkBuildingPlacement } from '../utils/placementCheck';
import type { GridCoord } from '../core/gameTypes';
import { activeGridOf } from '../core/systems/activeGrid';
import { isPanelFullscreen } from '../hooks/usePanelFullscreen';
import { placementRefusalAt, useGameStore } from './gameStore';
import { useUiStore } from './uiStore';

/** Предупреждения для здания «в руке» на клетке активной сетки; null — ставить нечего. */
export function placementCheckAt(pos: GridCoord) {
  const state = useGameStore.getState();
  const { kind, grid } = activeGridOf(state);
  const building = state.buildings.find((b) => b.id === grid.selectedBuildId);
  if (!building) return null;
  // На платформе энергопокрытие не проверяем: там своя сеть.
  return { building, check: checkBuildingPlacement(pos.x, pos.y, building, state.buildings, grid.tiles, kind === 'platform') };
}

/**
 * Поставить выбранное здание или сначала спросить. Окно — только когда есть о чём предупредить: строка
 * «бонус есть» — не повод для лишнего клика. Если здание всё равно не встанет, спрашивать не о чем —
 * пусть стор назовёт причину.
 */
export function requestPlacement(pos: GridCoord): void {
  const store = useGameStore.getState();
  const found = placementCheckAt(pos);
  const mustAsk =
    found !== null &&
    found.check.warnings.some((w) => w.level !== 'info') &&
    placementRefusalAt(store, pos, found.building) === null;
  if (mustAsk) useUiStore.getState().setPendingPlacement({ ...pos });
  else store.placeSelectedBuildAt(pos);
}

export function confirmPlacement(): void {
  const pos = useUiStore.getState().pendingPlacement;
  useUiStore.getState().setPendingPlacement(null);
  if (pos) useGameStore.getState().placeSelectedBuildAt(pos);
}

/**
 * «Взять» из каталога: здание в руке, дальше — нажатие на клетку. На телефоне каталог закрывает поле
 * целиком, поэтому уходит сам: где ставить, иначе не увидеть.
 */
export function takeBuilding(buildingId: string): void {
  const store = useGameStore.getState();
  // Выделенные клетки ждут своего действия, и нажатие по карте было бы сразу про два дела.
  useUiStore.getState().clearSelectedTiles();
  // «Рядом с «…»» относится к одной ссылке, а не к каждому генератору после неё.
  if (useUiStore.getState().mapHint?.beside) useUiStore.setState({ mapHint: null });
  store.selectBuild(buildingId);
  store.setHighlightedBuilding(buildingId);
  // Клетку отпускаем и до постройки: откажи стор — выбранная, она ждала бы нажатия, чтобы построить на ней же.
  store.selectTile(null);
  if (isPanelFullscreen()) useUiStore.getState().close();
}

/** «Поставить» из каталога: на клетку, которую игрок уже выбрал. Здание остаётся в руке. */
export function placeFromCatalog(buildingId: string, pos: GridCoord): void {
  takeBuilding(buildingId);
  // Стор мог не дать это здание в руку (чужая сетка) — ставить тогда было бы прежнее.
  if (activeGridOf(useGameStore.getState()).grid.selectedBuildId === buildingId) requestPlacement(pos);
}

/** Отказ снимает и клетку: здание остаётся в руке, но место игрок выберет заново. */
export function cancelPlacement(): void {
  useUiStore.getState().setPendingPlacement(null);
  useGameStore.getState().selectTile(null);
}

/** Убрать здание из руки; false — рука и так пуста. */
export function dropBuilding(): boolean {
  const store = useGameStore.getState();
  if (useUiStore.getState().pendingPlacement) {
    cancelPlacement();
    return true;
  }
  if (!activeGridOf(store).grid.selectedBuildId) return false;
  store.selectBuild(null);
  store.setHighlightedBuilding(null);
  return true;
}

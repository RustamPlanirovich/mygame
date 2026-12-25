/**
 * ПЕРЕХОДЫ К МЕСТУ НА КАРТЕ (bigplan 71). Рядом с marketNavigation и по той же причине: связывает
 * партию (где клетка) и оболочку интерфейса (что закрыть и что подсветить).
 */

import type { DepositType } from '../core/gameTypes';
import { findDepositSpot } from '../core/systems/depositSpot';
import { isLowScreen, isPanelFullscreen } from '../hooks/usePanelFullscreen';
import { revealCells } from './cameraView';
import { useGameStore } from './gameStore';
import { keepOnlyMinerOf } from './placement';
import { useUiStore } from './uiStore';

/**
 * Привести карту к свободной клетке с нужной жилой. false — показать нечего: игрок на платформе или
 * жилы на поле нет, тогда вызвавший открывает каталог, как раньше.
 */
export function showDepositTile(deposit: DepositType, minerId: string | null = null): boolean {
  const state = useGameStore.getState();
  if (state.galaxies.activePlatformId) return false;
  const spot = findDepositSpot(state.grid, deposit, state.buildings);
  if (!spot) return false;

  // Генератор, оставшийся в руке, вставал бы на показанную руду (bigplan 77).
  keepOnlyMinerOf(deposit);
  const ui = useUiStore.getState();
  // На телефоне каталог закрыл бы ту самую клетку, на компьютере он рядом и сразу нужен.
  if (isPanelFullscreen()) ui.close();
  else ui.openCatalog(null, minerId);
  ui.showTile(spot);
  return true;
}

/**
 * Шагу нужно место РЯДОМ с жилой, а не на ней: карта едет к ближайшей, но клетку не обводит и рукой не распоряжается.
 */
export function bringVeinIntoView(deposit: DepositType): void {
  const state = useGameStore.getState();
  const spot = findDepositSpot(state.grid, deposit, state.buildings);
  if (spot) revealCells([`${spot.x},${spot.y}`]);
}

/**
 * Привести карту к зданию на клетке и подсветить его. Клетку не выбираем: из списка «Здания» идут
 * смотреть одно за другим, а выбор подменил бы список инспектором. На телефоне панель закрывает поле —
 * её убираем, если не просили оставить.
 */
export function showBuildingTile(key: string, { keepPanel = false }: { keepPanel?: boolean } = {}): void {
  const [x, y] = key.split(',').map(Number);
  const ui = useUiStore.getState();
  if (isPanelFullscreen() && !keepPanel) ui.close();
  ui.showTile({ x, y, building: true });
}

/** То же для клетки БАЗЫ: плашка о ней приходит и тогда, когда игрок смотрит на платформу. */
export function showBaseTile(key: string): void {
  const state = useGameStore.getState();
  if (state.galaxies.activePlatformId) state.setActivePlatform(null);
  showBuildingTile(key);
}

/**
 * Выделить здания для полосы массовых действий и привести к ним карту (bigplan 73). Здание из руки
 * убираем: нажатие по карте было бы сразу и «поставить», и «добавить к выделению». На телефоне раздел
 * уходит — полоса с кнопками лежит на карте; боком панель занимает полполя, и её убираем тоже (bigplan 77).
 * `from` — клетка, на которую игрок смотрит: видна она — карта стоит на месте.
 */
export function selectBuildings(keys: string[], from?: string): void {
  if (keys.length === 0) return;
  const store = useGameStore.getState();
  store.selectBuild(null);
  store.setHighlightedBuilding(null);
  const ui = useUiStore.getState();
  ui.setSelectedTiles(keys);
  if (isPanelFullscreen() || isLowScreen()) ui.close();
  revealCells(keys, from);
}

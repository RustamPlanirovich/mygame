/**
 * ПЕРЕХОДЫ К МЕСТУ НА КАРТЕ (bigplan 71). Рядом с marketNavigation и по той же причине: связывает
 * партию (где клетка) и оболочку интерфейса (что закрыть и что подсветить).
 */

import type { DepositType } from '../core/gameTypes';
import { findDepositSpot } from '../core/systems/depositSpot';
import { isPanelFullscreen } from '../hooks/usePanelFullscreen';
import { useGameStore } from './gameStore';
import { useUiStore } from './uiStore';

/**
 * Привести карту к свободной клетке с нужной жилой. false — показать нечего: игрок на платформе или
 * жилы на поле нет, тогда вызвавший открывает каталог, как раньше.
 */
export function showDepositTile(deposit: DepositType): boolean {
  const state = useGameStore.getState();
  if (state.galaxies.activePlatformId) return false;
  const spot = findDepositSpot(state.grid, deposit, state.buildings);
  if (!spot) return false;

  const ui = useUiStore.getState();
  // На телефоне каталог закрыл бы ту самую клетку, на компьютере он рядом и сразу нужен.
  if (isPanelFullscreen()) ui.close();
  else ui.open('build');
  ui.showTile(spot);
  return true;
}

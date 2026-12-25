/**
 * «‹» И «НАЗАД» ТЕЛЕФОНА: вернуться туда, откуда пришли (bigplan 77). Рядом с mapNavigation и по той же причине:
 * связывает оболочку (раздел, вкладка, дорога) и партию (какая клетка выбрана и чья карта на экране).
 */
import { activeGridOf } from '../core/systems/activeGrid';
import { getBasePos } from '../core/systems/baseGrid';
import type { TileAt } from '../core/systems/panelTrail';
import { useGameStore } from './gameStore';
import { useUiStore } from './uiStore';

/** Стоит ли на клетке то, чью карточку показывали: снесённое вернуло бы пустую клетку вместо списка. */
function stillThere(tile: TileAt): boolean {
  const { kind, grid } = activeGridOf(useGameStore.getState());
  if (grid.tiles[`${tile.x},${tile.y}`]) return true;
  const base = getBasePos(grid);
  return kind === 'base' && base.x === tile.x && base.y === tile.y;
}

export function goBack(): void {
  const game = useGameStore.getState();
  const place = useUiStore.getState().stepBack();
  if (!place) {
    // Карточка здания, выбранного на карте: назад — к списку зданий, из списка — в меню.
    if (useUiStore.getState().section === 'inspector' && activeGridOf(game).grid.selected) game.selectTile(null);
    else useUiStore.getState().open('menu');
    return;
  }
  // Ссылка могла увести с платформы на базу и обратно: раздел без своей карты показал бы чужую.
  const { platforms, activePlatformId } = game.galaxies;
  const stands = place.platformId === null || platforms.some((p) => p.id === place.platformId);
  if (stands && (activePlatformId ?? null) !== place.platformId) game.setActivePlatform(place.platformId);

  const selected = activeGridOf(useGameStore.getState()).grid.selected;
  const tile = place.tile && (place.section === 'build' || stillThere(place.tile)) ? place.tile : null;
  if (selected?.x !== tile?.x || selected?.y !== tile?.y) useGameStore.getState().selectTile(tile);
}

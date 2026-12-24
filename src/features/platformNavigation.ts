/**
 * ПЕРЕЙТИ НА ПЛАТФОРМУ (bigplan 73). Одна функция на карточку, раздел «Бой» и постройку новой: раньше после
 * покупки игрок оставался на базе, а на телефоне открытая панель закрывала платформу, на которую он перешёл.
 */
import { isPanelFullscreen } from '../hooks/usePanelFullscreen';
import { useGameStore } from './gameStore';
import { useUiStore } from './uiStore';

export function goToPlatform(platformId: string): void {
  // Здание в руке — из каталога базы: на платформе его поставить нельзя.
  useGameStore.getState().selectBuild(null);
  useGameStore.getState().setActivePlatform(platformId);
  if (isPanelFullscreen()) useUiStore.getState().close();
}

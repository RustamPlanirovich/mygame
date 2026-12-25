/** Партия на экране — теми же словами, что и записанные: сервер о ней ещё ничего нового не знает (bigplan 73, 77). */
import { currentChapter, storyPrestigeOf } from '../core/constants/chapters';
import { isSandboxMap } from '../core/constants/maps';
import type { PartySummary } from '../core/i18n/saveTexts';
import { useGameStore } from './gameStore';

/** На сейчас, без подписки: окна, которые её показывают, и так перерисовываются раз в секунду. */
export function currentParty(): PartySummary {
  const state = useGameStore.getState();
  return {
    chapter: currentChapter(storyPrestigeOf(state)).number,
    buildings: Object.keys(state.grid.tiles).length,
    credits: state.currency.credits.toString(),
    qp: state.prestige.availableQuantumPoints,
    sandbox: isSandboxMap(state.maps.currentMapId),
  };
}

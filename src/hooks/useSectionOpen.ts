import { useGameStore } from '../features/gameStore';
import type { PanelSectionId } from '../features/uiStore';
import { canOpenSection } from '../core/systems/sectionAccess';

/** Открыт ли раздел сейчас. Ссылку в закрытый не показываем: она открывала общее меню (bigplan 71). */
export const useSectionOpen = (section: PanelSectionId): boolean =>
  useGameStore((s) => canOpenSection(s, section));

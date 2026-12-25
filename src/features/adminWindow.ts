/**
 * КУДА ОТКРЫТЬ АДМИНКУ (bigplan 77).
 *
 * Открыта ли панель, знал только GameApp, поэтому из «Связи», чата и полосы пробных правок в неё было не попасть: имя
 * игрока приходилось запоминать и искать руками. Здесь лишь «открыта ли, на какой вкладке и чья карточка»: сама панель
 * и её данные (`adminStore`) по-прежнему грузятся, только когда её открыли.
 */
import { create } from 'zustand';

export type AdminTabId = 'overview' | 'contact' | 'players' | 'audit' | 'announcements' | 'tiles' | 'ai' | 'server';

interface AdminWindowState {
  open: boolean;
  tab: AdminTabId;
  /** Чью карточку показать; панель забирает номер и обнуляет его. */
  playerId: number | null;
  /** С какого раздела чисел открыть «Редактор игры»; редактор забирает его при открытии. */
  editorGroup: string | null;
}

export const useAdminWindow = create<AdminWindowState>(() => ({ open: false, tab: 'overview', playerId: null, editorGroup: null }));

/** Уже открытая панель вкладку не меняет, если её не назвали: карточка ложится поверх того, что на экране. */
export function openAdmin(target: { tab?: AdminTabId; playerId?: number | string } = {}): void {
  useAdminWindow.setState((s) => ({
    open: true,
    tab: target.tab ?? (s.open ? s.tab : 'overview'),
    playerId: target.playerId === undefined ? null : Number(target.playerId),
  }));
}

export const setAdminTab = (tab: AdminTabId): void => useAdminWindow.setState({ tab });
/** «Пределы меняются там-то» — кнопкой, а не адресом словами. */
export const openEditorGroup = (editorGroup: string): void => useAdminWindow.setState({ tab: 'tiles', editorGroup });
export const closeAdmin = (): void => useAdminWindow.setState({ open: false, playerId: null });

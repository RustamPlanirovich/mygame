/** Отложенный игроком вопрос о сохранении: закрыл окно — индикатор в шапке откроет его снова. */
import { create } from 'zustand';

interface SaveGuardState {
  dismissed: boolean;
  dismiss: () => void;
  reopen: () => void;
}

export const useSaveGuard = create<SaveGuardState>((set) => ({
  dismissed: false,
  dismiss: () => set({ dismissed: true }),
  reopen: () => set({ dismissed: false }),
}));

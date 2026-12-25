/**
 * Своё «Имя в игре» — одно на «Профиль» и на предложение его выбрать (bigplan 73): выбрал в одном месте, и второе уже
 * не предлагает. Имя живёт на сервере, а не в сейве: оно одно на все игры аккаунта, и видят его другие.
 */
import { create } from 'zustand';
import { authErrorMessage } from '../core/auth/authErrors';
import type { OwnName } from '../core/auth/playerName';
import { changeOwnName, getOwnName, keepOwnName } from '../utils/authApi';

interface OwnNameState {
  /** null — сервер ещё не ответил. */
  own: OwnName | null;
  load: () => Promise<void>;
  /** null — сохранено, иначе текст отказа для игрока. */
  save: (name: string) => Promise<string | null>;
  /** «Оставить так». */
  keep: () => Promise<void>;
}

/** Имя, под которым игрока видят другие; undefined — сервер ещё не ответил. */
export const selectOwnName = (s: Pick<OwnNameState, 'own'>): string | undefined => s.own?.name;

export const useOwnNameStore = create<OwnNameState>((set) => ({
  own: null,

  load: async () => {
    const result = await getOwnName();
    // Не ответил — показываем, что было: имя не то, ради чего стоит пугать ошибкой.
    if (result.ok) set({ own: result });
  },

  save: async (name) => {
    const result = await changeOwnName(name);
    if (!result.ok) return authErrorMessage(result);
    set({ own: result });
    return null;
  },

  keep: async () => {
    // Полоса уходит сразу. Не записалось — предложим ещё раз при следующем входе, это не страшно.
    set((state) => (state.own ? { own: { ...state.own, offer: false } } : state));
    await keepOwnName();
  },
}));

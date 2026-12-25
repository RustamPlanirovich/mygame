/**
 * Вкладка игры для тестов: свои копии стора, сессии сейва и действий. Сервер и localStorage у всех
 * вкладок общие — как у настоящего браузера, поэтому «две вкладки» и «F5» проверяются буквально.
 */
import { vi } from 'vitest';
import { D } from '../../core/math/format';
import { createFakeStorage } from './fakeSaveServer';

/** `storage` — sessionStorage вкладки: у каждой свой, а F5 — это новая вкладка с прежним. */
export async function openTab(userId = 1, storage: Storage = createFakeStorage()) {
  vi.stubGlobal('sessionStorage', storage);
  vi.resetModules();
  const [{ useGameStore, snapshotWorkingSave }, session, actions] = await Promise.all([
    import('../gameStore'),
    import('../saveRevision'),
    import('../saveActions'),
  ]);
  session.setSaveUser(userId);
  return {
    store: useGameStore,
    game: () => useGameStore.getState(),
    session: session.getSaveSession,
    closeSession: session.closeSaveSession,
    writerId: session.getWriterId,
    snapshot: snapshotWorkingSave,
    actions,
    load: () => useGameStore.getState().loadGame(),
    save: (reason?: Parameters<ReturnType<typeof useGameStore.getState>['saveGame']>[0]) => useGameStore.getState().saveGame(reason),
    /** Кредиты — отметка, по которой в тесте узнают, чья это база. */
    setCredits: (n: number) => useGameStore.setState((s) => ({ currency: { ...s.currency, credits: D(n) } })),
    credits: () => useGameStore.getState().currency.credits.toNumber(),
  };
}

export type GameTab = Awaited<ReturnType<typeof openTab>>;

/** Видимость страницы: одна на тест, потому что активна всегда одна вкладка. */
export function setVisibility(state: 'visible' | 'hidden'): void {
  vi.stubGlobal('document', { visibilityState: state });
}

/** Дать отработать начатым, но не ожидаемым записям. */
export const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

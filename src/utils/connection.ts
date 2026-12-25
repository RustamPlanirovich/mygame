/**
 * ЕСТЬ ЛИ СВЯЗЬ С ИГРОЙ (bigplan 77).
 *
 * `navigator.onLine` знает только про кабель: сервер перезапускают, Wi-Fi без интернета — для него всё в порядке.
 * Поэтому рядом лежит то, что вкладка видела сама: поток событий оборвался, запись не дошла. Это подозрение, а не
 * приговор — перед тем как отказать игроку, спрашивают сам сервер (`siteAnswers`).
 */
import { create } from 'zustand';

export const useConnection = create<{ lost: boolean }>(() => ({ lost: false }));

/** Сообщают поток событий и запись сейва: дошло или нет. */
export function noteConnection(ok: boolean): void {
  if (useConnection.getState().lost === ok) useConnection.setState({ lost: !ok });
}

export const browserOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Похоже, что связи нет. */
export const connectionDoubtful = (): boolean => browserOffline() || useConnection.getState().lost;

const SITE_TIMEOUT_MS = 8000;

/** Отвечает ли сервер, который раздаёт игру. Без кэша: ответ из него ничего не доказывает. */
export const siteAnswers = (): Promise<boolean> =>
  fetch(window.location.pathname, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(SITE_TIMEOUT_MS) }).then(
    (response) => response.ok,
    () => false,
  );

import { useCallback, useEffect, useState, type ComponentType } from 'react';
import type { GameAppProps } from '../GameApp';
import { isChunkLoadError, loadWithRetry } from '../utils/chunkLoad';
import { isAuthenticated } from '../utils/settingsApi';

/*
 * ИГРА ОТДЕЛЬНЫМ ФАЙЛОМ (аудит 12.2026, п. 83).
 *
 * Форма входа ждала загрузки всей игры: 644 КБ сжатого кода, на медленной сети около пяти секунд
 * заставки. Теперь App несёт только вход, а игра приезжает следом.
 *
 * Не `lazy()`, а своё состояние: отказ здесь значит «нет связи», а не «сломался раздел». Игроку
 * нужен экран с автоповтором, а граница ошибок показала бы вместо него «Сбой: Приложение».
 */
const importGame = (): Promise<ComponentType<GameAppProps>> => import('../GameApp').then((m) => m.GameApp);

// Токен есть — скорее всего войдём: качаем игру вместе с проверкой входа, а не после неё.
if (isAuthenticated()) void importGame().catch(() => undefined);

/** Сколько ждать спокойной минуты, прежде чем качать игру под формой входа. */
const IDLE_TIMEOUT_MS = 3000;
const SERVER_TIMEOUT_MS = 8000;

/** Отвечает ли сервер, который раздаёт игру. Без кэша: ответ из него ничего не доказывает. */
const siteAnswers = (): Promise<boolean> =>
  fetch(window.location.pathname, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(SERVER_TIMEOUT_MS) }).then(
    (response) => response.ok,
    () => false,
  );

export interface GameModule {
  Game: ComponentType<GameAppProps> | null;
  /** Файлы игры не скачались. */
  failed: boolean;
  /** Идёт повтор. */
  busy: boolean;
  retry: () => void;
}

/**
 * `wanted` — игрок вошёл, игра нужна сейчас. Иначе (на экране форма входа) она подкачивается в
 * свободное время: вход перезагружает страницу, и к этому моменту файлы уже в кэше браузера.
 */
export function useGameModule(wanted: boolean): GameModule {
  const [Game, setGame] = useState<ComponentType<GameAppProps> | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState<{ error: unknown } | null>(null);

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    loadWithRetry(importGame).then(
      (component) => {
        // Функция-компонент в сеттере выглядела бы обновлением состояния, поэтому в обёртке.
        if (!cancelled) setGame(() => component);
      },
      (error: unknown) => {
        if (cancelled) return;
        if (isChunkLoadError(error)) setFailed(true);
        else setBroken({ error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [wanted]);

  useEffect(() => {
    if (wanted) return;
    const prefetch = () => void importGame().catch(() => undefined);
    if (typeof window.requestIdleCallback !== 'function') {
      const id = window.setTimeout(prefetch, IDLE_TIMEOUT_MS); // Safari
      return () => window.clearTimeout(id);
    }
    const id = window.requestIdleCallback(prefetch, { timeout: IDLE_TIMEOUT_MS });
    return () => window.cancelIdleCallback(id);
  }, [wanted]);

  /*
   * Повтор — обновлением страницы, а не вторым `import()`. Chromium помнит неудачный импорт, пока
   * страница открыта: сколько ни повторяй, запроса к серверу больше не будет, и вернувшаяся связь
   * не помогла бы. Терять при этом нечего — игра ещё не открыта. Но сначала убеждаемся, что сервер
   * отвечает: без связи обновление заменило бы наш экран браузерным «Нет подключения».
   */
  const retry = useCallback(() => {
    setBusy(true);
    void siteAnswers().then((answers) => {
      if (answers) window.location.reload();
      else setBusy(false);
    });
  }, []);

  // Файл приехал, но сам упал: это ошибка игры, а не связи, — её покажет граница ошибок.
  if (broken) throw broken.error;

  return { Game, failed, busy, retry };
}

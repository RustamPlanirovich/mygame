import { useEffect } from 'react';
import { useGameStore } from '../features/gameStore';
import { autosaveDelayMs } from '../features/savePolicy';

/**
 * Автосейв по таймеру.
 *
 * Можно ли сейчас писать, решает сама запись (savePolicy.refuseWrite): в скрытой вкладке таймер
 * молчит, до загрузки сейва — тоже. Здесь только расписание: 30 секунд, а после сбоя сети —
 * 5, 10, 20 (аудит 12.2026, п. 19): раньше упавшая запись ждала следующего круга, и две подряд
 * стоили минуты игры.
 */
export const useAutosave = (intervalSeconds: number = 30, enabled: boolean = true) => {
  useEffect(() => {
    if (!enabled) return;

    let dueAt = Date.now() + intervalSeconds * 1000;
    let failures = 0;
    let busy = false;

    const id = setInterval(() => {
      if (busy || Date.now() < dueAt) return;
      busy = true;
      void useGameStore
        .getState()
        .saveGame('timer')
        .then((result) => {
          failures = !result.ok && result.retry ? failures + 1 : 0;
        })
        .catch((e: unknown) => console.warn('[autosave] запись сорвалась', e))
        .finally(() => {
          busy = false;
          dueAt = Date.now() + autosaveDelayMs(failures, intervalSeconds);
        });
    }, 1000);

    return () => clearInterval(id);
  }, [intervalSeconds, enabled]);
};

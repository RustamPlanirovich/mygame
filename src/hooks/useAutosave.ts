import { useEffect } from 'react';
import { useGameStore } from '../features/gameStore';
import { awayClock } from '../features/awayClock';
import { settleAway } from '../features/saveActions';
import { autosaveDelayMs } from '../features/savePolicy';
import { useConnection } from '../utils/connection';

/**
 * Автосейв по таймеру.
 *
 * Можно ли сейчас писать, решает сама запись (savePolicy.refuseWrite): в скрытой вкладке таймер
 * молчит, до загрузки сейва — тоже. Здесь только расписание: 30 секунд, а после сбоя сети —
 * 5, 10, 20 (аудит 12.2026, п. 19): раньше упавшая запись ждала следующего круга, и две подряд
 * стоили минуты игры.
 *
 * Отсчёт — по часам страницы, а не компьютера: переведённые назад останавливали автосейв на всё лишнее время
 * (bigplan 77).
 */
export const useAutosave = (intervalSeconds: number = 30, enabled: boolean = true) => {
  useEffect(() => {
    if (!enabled) return;

    let dueAt = performance.now() + intervalSeconds * 1000;
    let failures = 0;
    let busy = false;

    const id = setInterval(() => {
      if (busy || performance.now() < dueAt) return;
      busy = true;
      // Долг за отсутствие закрываем до записи: иначе сервер запомнил бы партию, в которой его ещё нет.
      void (awayClock.owedMs !== 0 ? settleAway() : Promise.resolve())
        .then(() => useGameStore.getState().saveGame('timer'))
        .then((result) => {
          failures = !result.ok && result.retry ? failures + 1 : 0;
        })
        .catch((e: unknown) => console.warn('[autosave] запись сорвалась', e))
        .finally(() => {
          busy = false;
          dueAt = performance.now() + autosaveDelayMs(failures, intervalSeconds);
        });
    }, 1000);

    // Связь вернулась — пишем сразу, а не через полминуты: до записи партия живёт только в этом браузере.
    const onOnline = () => {
      dueAt = 0;
    };
    window.addEventListener('online', onOnline);
    // Перезапуск сервера браузеру не виден: о конце беды говорит поток событий.
    const offConnection = useConnection.subscribe(({ lost }) => {
      if (!lost && failures > 0) dueAt = 0;
    });

    return () => {
      clearInterval(id);
      window.removeEventListener('online', onOnline);
      offConnection();
    };
  }, [intervalSeconds, enabled]);
};

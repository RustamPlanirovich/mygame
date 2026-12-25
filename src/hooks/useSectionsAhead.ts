import { useEffect } from 'react';
import { loadAhead } from '../utils/chunkLoad';

/** Сперва игра: первые полминуты игрок ждёт карту, сейв и поток, а не разделы. */
const START_MS = 30_000;
/** Между файлами: разбор большого раздела не должен попадать кадр в кадр со следующим. */
const PAUSE_MS = 400;
/** Связи нет или вкладку убрали — заглядываем реже. */
const WAIT_MS = 10_000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const idle = () =>
  new Promise<void>((resolve) => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => resolve(), { timeout: 2_000 });
    else resolve(); // Safari
  });

/** Игрок попросил браузер беречь трафик: лишнего не качаем. */
const savesData = () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

/**
 * Файлы разделов — заранее, пока связь есть (bigplan 77): иначе раздел, впервые открытый в минуту обрыва или после
 * выкатки, не открывался до перезагрузки страницы.
 */
export function useSectionsAhead(): void {
  useEffect(() => {
    if (savesData()) return;
    let stopped = false;
    const id = window.setTimeout(() => {
      void loadAhead(async () => {
        await wait(document.hidden || navigator.onLine === false ? WAIT_MS : PAUSE_MS);
        await idle();
        return !stopped;
      });
    }, START_MS);
    return () => {
      stopped = true;
      window.clearTimeout(id);
    };
  }, []);
}

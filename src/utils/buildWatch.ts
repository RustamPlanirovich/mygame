/**
 * ВЫШЛА ЛИ НОВАЯ ВЕРСИЯ (bigplan 77).
 *
 * Открытая вкладка живёт неделями и о выкатке не узнавала: игрок играл в старую игру, пока новая не записывала его
 * партию первой, — и тогда вкладка просто переставала сохранять. Сервер при каждом подключении к потоку называет
 * главный файл своей сборки, вкладка сверяет его со своим. Выкатка рвёт поток, поэтому узнают о ней за секунды.
 */
import { create } from 'zustand';

export const useBuildWatch = create<{ outdated: boolean }>(() => ({ outdated: false }));

/** Главный файл, с которого открыта эта страница; в разработке сборки нет — null. */
export function ownEntry(src: string | null | undefined): string | null {
  return src?.match(/\/(assets\/[^?#]+\.js)/)?.[1] ?? null;
}

export const isOutdated = (own: string | null, served: string | null | undefined): boolean =>
  own !== null && typeof served === 'string' && served !== '' && served !== own;

export function noteServerBuild(served: string | null | undefined): void {
  const own = ownEntry(document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src);
  // Откатили выкатку — предложение снимается само.
  if (own !== null && served) useBuildWatch.setState({ outdated: isOutdated(own, served) });
}

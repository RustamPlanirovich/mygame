import type { Notification } from '../gameTypes';

/**
 * Сколько уведомлений помнит партия (bigplan 77). Было пятьдесят: за ночь с волнами и постройками начало уходило, а
 * «Журнал» — единственное место, где их можно прочитать после плашки. Лежат в сейве, поэтому и не без предела.
 */
export const NOTICE_LIMIT = 150;

/** Свежие — первыми; старое уходит с конца. */
export const keepNotices = <T,>(notices: readonly T[]): T[] => notices.slice(0, NOTICE_LIMIT);

/** Плашку показывают у записанного «сейчас» (Toasts); запись минутной давности ложится в журнал молча. */
const QUIET_MS = 60_000;

/**
 * Рассказ об отлучке — в журнал: окно закрывают и второй раз не откроют (bigplan 77). Туда же, без плашек, — всё, что
 * закончилось без игрока: двадцать «Улучшение завершено» разом закрывали окно, где то же самое уже сказано.
 */
export function withAwayNotice(
  current: readonly Notification[],
  before: readonly Notification[],
  notice: { title: string; message: string },
  now: number,
): Notification[] {
  const known = new Set(before.map((n) => n.id));
  const at = now - QUIET_MS;
  const quiet = current.map((n) => (known.has(n.id) ? n : { ...n, timestamp: Math.min(n.timestamp, at) }));
  return keepNotices([{ id: `away_${now}`, type: 'info', ...notice, timestamp: at, read: false }, ...quiet]);
}

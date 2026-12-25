/**
 * ПЛАШКА ↔ «ЖУРНАЛ» (bigplan 77): что показали — прочитано, что сказал интерфейс — записано.
 *
 * «Куплено», «Кредит закрыт», «Гильдия включила…» жили три секунды в своём списке и не попадали никуда. Пишем их в тот
 * же список партии, где лежат сообщения шага игры: два журнала пришлось бы читать по очереди.
 */
import type { Notification } from '../core/gameTypes';
import { keepNotices, markRead } from '../core/systems/noticeLog';
import { isLogged, type UiNotice } from '../utils/notifications';
import { useGameStore } from './gameStore';
import { isSaveLoaded } from './saveRevision';

/** Номер записи о сообщении интерфейса: по нему очередь не покажет её второй раз. */
export const uiNoticeId = (id: string) => `ui_${id}`;
export const isUiNotice = (notice: Pick<Notification, 'id'>): boolean => notice.id.startsWith('ui_');

/** «Куплено: руда, 5 шт.» — заголовок и подробность; без двоеточия всё — заголовок. */
export function splitNotice(message: string): Pick<Notification, 'title' | 'message'> {
  const at = message.indexOf(': ');
  return at > 0 && at <= 40 ? { title: message.slice(0, at), message: message.slice(at + 2) } : { title: message, message: '' };
}

const setNotices = (change: (notices: Notification[]) => Notification[]): void =>
  useGameStore.setState((state) => {
    const notifications = change(state.galaxies.notifications);
    return notifications === state.galaxies.notifications ? state : { galaxies: { ...state.galaxies, notifications } };
  });

/** Записать сказанное интерфейсом. Повторный вызов с тем же списком ничего не меняет. */
export function logUiNotices(shown: readonly UiNotice[]): void {
  // Партия ещё грузится — открывшийся сейв стёр бы запись.
  if (!isSaveLoaded()) return;
  setNotices((notices) => {
    const known = new Set(notices.map((n) => n.id));
    const fresh = shown.filter((n) => isLogged(n) && !known.has(uiNoticeId(n.id)));
    if (fresh.length === 0) return notices;
    const entries = fresh.map((n): Notification => ({
      id: uiNoticeId(n.id),
      type: n.type === 'error' ? 'warning' : n.type,
      ...splitNotice(n.message),
      timestamp: n.at,
      read: false,
      ...(n.link && { link: n.link }),
    }));
    return keepNotices([...entries.reverse(), ...notices]);
  });
}

/** Отметить прочитанными; null — все: игрок открыл «Сообщения». */
export const markNoticesRead = (ids: ReadonlySet<string> | null): void => setNotices((notices) => markRead(notices, ids));

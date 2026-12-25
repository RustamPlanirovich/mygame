/**
 * УВЕДОМЛЕНИЯ С СЕРВЕРА → «ЖУРНАЛ» (bigplan 77). Сделка на бирже, возврат займа, гильдия: случилось без игрока.
 *
 * Забираем только в загруженную партию — иначе список затёр бы открывшийся сейв. «Получено» говорим после того, как
 * уведомление оказалось в партии: оборвалось посередине — придёт ещё раз, а повтор отсеет номер.
 */
import type { Notification } from '../core/gameTypes';
import { noticeText } from '../core/i18n/noticeText';
import { readGoalTarget } from '../core/systems/goalTarget';
import { keepNotices } from '../core/systems/noticeLog';
import type { PlayerNoticePayload } from '../utils/serverStream';
import { getAuthHeaders } from '../utils/settingsApi';
import { useAdvisorStore } from './advisorStore';
import { useGameStore } from './gameStore';
import { useMarketStore } from './marketStore';
import { isSaveLoaded } from './saveRevision';

const noticeId = (id: string) => `srv_${id}`;

const toNotification = (n: PlayerNoticePayload, timestamp: number): Notification => {
  const link = readGoalTarget(n.link);
  return { id: noticeId(n.id), type: n.tone, title: noticeText(n.title), message: noticeText(n.message), timestamp, read: false, ...(link && { link }) };
};

/**
 * Новые уведомления — в список партии. Плашку показывают у того, что записано «сейчас», поэтому одно пришедшее видно
 * сразу само, а пачка за отлучку ложится в журнал своим временем и сверху называется одной строкой.
 */
export function mergeNotices(current: readonly Notification[], incoming: readonly PlayerNoticePayload[], now: number): Notification[] | null {
  const known = new Set(current.map((n) => n.id));
  const fresh = incoming.filter((n) => !known.has(noticeId(n.id)));
  if (fresh.length === 0) return null;
  if (fresh.length === 1) return keepNotices([toNotification(fresh[0], now), ...current]);
  const summary: Notification = {
    id: `srv_summary_${fresh.at(-1)!.id}`,
    type: 'info',
    title: `Пока вас не было: ${fresh.length} новых`,
    message: `${fresh.slice(-2).map((n) => noticeText(n.title)).join('. ')}${fresh.length > 2 ? ' — и другое' : ''}.`,
    timestamp: now,
    link: { to: 'journal', tab: 'messages' },
    read: false,
  };
  const all = [summary, ...fresh.map((n) => toNotification(n, Math.min(n.createdAt, now))), ...current];
  return keepNotices(all.sort((a, b) => b.timestamp - a.timestamp));
}

function deliver(incoming: readonly PlayerNoticePayload[]): void {
  useGameStore.setState((state) => {
    const notifications = mergeNotices(state.galaxies.notifications, incoming, Date.now());
    return notifications ? { galaxies: { ...state.galaxies, notifications } } : state;
  });
  // Заём взяли или вернули — деньги в сейфе и списки займов уже другие, а на экране стояли прежние.
  if (incoming.some((n) => readGoalTarget(n.link)?.to === 'finance')) {
    void useAdvisorStore.getState().fetchMyP2PData();
    void useMarketStore.getState().fetchVault();
  }
  const upTo = Math.max(...incoming.map((n) => Number(n.id)));
  void fetch('/api/notices/received', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ upTo }),
  }).catch(() => undefined);
}

/** Пришло по потоку. Партия ещё грузится — не теряем: заберёт запрос после загрузки. */
export function receivePlayerNotice(notice: PlayerNoticePayload): void {
  if (isSaveLoaded()) deliver([notice]);
}

/** Всё, что накопилось без игрока: после загрузки партии и после обрыва связи. */
export async function fetchPlayerNotices(): Promise<void> {
  if (!isSaveLoaded()) return;
  try {
    const response = await fetch('/api/notices', { headers: getAuthHeaders() });
    const body = response.ok ? await response.json() : null;
    // Пока ждали ответ, партию могли закрыть.
    if (Array.isArray(body?.notices) && body.notices.length > 0 && isSaveLoaded()) deliver(body.notices);
  } catch {
    // Нет связи — уведомления ждут на сервере, заберём после подключения.
  }
}

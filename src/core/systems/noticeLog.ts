/**
 * СПИСОК СООБЩЕНИЙ ПАРТИИ: сколько помнить, как разложить и что игрок ещё не видел (bigplan 77).
 *
 * «Журнал» — единственное место, где сообщение можно прочитать после плашки. Было пятьдесят записей: за два часа с
 * волнами и постройками начало уходило. Лежат в сейве, поэтому и не без предела.
 */
import type { Notification, RandomEventsState } from '../gameTypes';
import { EVENT_CONFIGS } from '../constants/randomEvents';
import { wholeNumber } from '../i18n/rewardLabel';
import { formatMultiplier, formatPercent } from '../math/format';
import type { GoalTarget } from './goalLinks';
import { isCleanWave, type WaveReport } from './waveThreat';

export const NOTICE_LIMIT = 150;
/** Столько одинаковых по названию не трогаем, даже когда список полон. */
const SAME_TITLE_KEPT = 12;

type Listed = Pick<Notification, 'title' | 'timestamp'>;

/**
 * Свежие — первыми, лишнее уходит. Сначала — повторы: волна каждые две минуты вытеснила бы за вечер всё остальное, и
 * «Месторождение выработано» было бы не найти среди сотни «Волна отбита».
 */
export function keepNotices<T extends Listed>(notices: readonly T[]): T[] {
  // Не все дописывают в начало: приписанное в конец считалось бы самым старым и обрезалось первым.
  const list = notices.every((n, i) => i === 0 || notices[i - 1].timestamp >= n.timestamp)
    ? [...notices]
    : [...notices].sort((a, b) => b.timestamp - a.timestamp);
  if (list.length <= NOTICE_LIMIT) return list;
  const count = new Map<string, number>();
  for (const { title } of list) count.set(title, (count.get(title) ?? 0) + 1);
  let extra = list.length - NOTICE_LIMIT;
  const kept: T[] = [];
  for (const notice of [...list].reverse()) {
    const same = count.get(notice.title)!;
    if (extra > 0 && same > SAME_TITLE_KEPT) {
      count.set(notice.title, same - 1);
      extra--;
    } else kept.push(notice);
  }
  return kept.reverse().slice(0, NOTICE_LIMIT);
}

/** Начался новый забег: сообщения остаются, а «Показать» на клетку прежней базы привёл бы не туда. */
export const noticesOfPastRun = (notices: readonly Notification[]): Notification[] =>
  notices.map(({ tile: _tile, link, ...rest }) => (link && link.to !== 'tile' ? { ...rest, link } : rest));

/** Разделы фильтра. «Игроки» — то, что прислал сервер: сделки, займы, гильдия. */
export type NoticeFilter = 'all' | 'alarm' | 'event' | 'players';

const EVENT_TITLES = new Set<string>(Object.values(EVENT_CONFIGS).map((config) => config.title));

export const SERVER_NOTICE_PREFIX = 'srv_';

export function noticeMatches(notice: Pick<Notification, 'id' | 'type' | 'title'>, filter: NoticeFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'alarm':
      return notice.type === 'attack' || notice.type === 'warning';
    case 'event':
      return EVENT_TITLES.has(notice.title);
    case 'players':
      return notice.id.startsWith(SERVER_NOTICE_PREFIX);
  }
}

/** Рядовое в счёт не идёт: «Здание построено» пропустить не жалко, а число горело бы всегда. */
export const isMissed = (notice: Pick<Notification, 'read' | 'routine'>): boolean => !notice.read && !notice.routine;

export const missedCount = (notices: readonly Pick<Notification, 'read' | 'routine'>[]): number =>
  notices.reduce((sum, notice) => sum + (isMissed(notice) ? 1 : 0), 0);

/** Непросмотренные, которые ведут в это место, — для значка на его пункте меню. Сервер шлёт их со ссылкой. */
export const missedLinked = (notices: readonly Pick<Notification, 'id' | 'read' | 'routine' | 'link'>[], to: GoalTarget['to']): string[] =>
  notices.filter((notice) => isMissed(notice) && notice.link?.to === to).map((notice) => notice.id);

/** Отметить прочитанными. Менять нечего — та же ссылка: список держит подписчиков. null — все. */
export function markRead(notices: Notification[], ids: ReadonlySet<string> | null): Notification[] {
  const fits = (notice: Notification) => !notice.read && (ids === null || ids.has(notice.id));
  return notices.some(fits) ? notices.map((notice) => (fits(notice) ? { ...notice, read: true } : notice)) : notices;
}

/** Куда ведёт сообщение: точное место, клетка или раздел — в этом порядке. Одно на плашку и «Журнал». */
export const noticePlace = (n: Pick<Notification, 'link' | 'tile' | 'section'>): GoalTarget | null =>
  n.link ?? (n.tile ? { to: 'tile', key: n.tile } : n.section ? { to: 'section', section: n.section } : null);

export interface NoticeRow {
  head: Notification;
  /** Такие же раньше: «Здание построено ×6». */
  rest: Notification[];
}

/** На сколько строк назад ищем такое же: постройки и волны идут вперемешку. */
const FOLD_LOOKBACK = 3;
const FOLD_GAP_MS = 30 * 60_000;

/** Повторы рядом — одной строкой: рядовые, тревоги и слово в слово те же. */
export function foldNotices(notices: readonly Notification[]): NoticeRow[] {
  const rows: NoticeRow[] = [];
  for (const notice of notices) {
    const same = rows.slice(-FOLD_LOOKBACK).find(({ head, rest }) => {
      if (head.title !== notice.title || head.type !== notice.type) return false;
      if (!(notice.routine || notice.type === 'attack' || head.message === notice.message)) return false;
      return (rest.at(-1) ?? head).timestamp - notice.timestamp <= FOLD_GAP_MS;
    });
    if (same) same.rest.push(notice);
    else rows.push({ head: notice, rest: [] });
  }
  return rows;
}

/**
 * Случайные события старше первой записи списка. Их история жила отдельной вкладкой и дольше: без этого вкладку убрали
 * бы вместе с тем, что в ней уже лежит. Новые приходят обычным сообщением, второй раз их не показываем.
 */
export function olderEvents(notices: readonly Notification[], history: RandomEventsState['eventHistory']): Notification[] {
  const oldest = notices.at(-1)?.timestamp ?? Infinity;
  return history
    .filter((event) => event.timestamp < oldest)
    .map((event, i) => ({
      id: `event_${event.timestamp}_${i}`,
      type: 'info' as const,
      title: event.title,
      message: event.details ?? '',
      timestamp: event.timestamp,
      read: true,
    }));
}

/** Что кладёт в список шаг игры: номер и время ставит он сам. `read` — в «Журнал», но не плашкой. */
export type TickNotice = Omit<Notification, 'id' | 'timestamp' | 'read'> & { read?: boolean };

/**
 * Чем кончилась волна. Об атаке игра говорила, а об исходе — нигде, кроме панели «Бой», и та помнит только последнюю.
 * Плашкой не показываем: волна раз в две минуты.
 */
export function waveNotice({ power, lostShare, threatBefore, threatAfter, credits }: WaveReport): TickNotice {
  const details = [
    `сила ${formatMultiplier(power)}`,
    ...(lostShare > 0 && lostShare < 1 ? [`корпус потерял ${formatPercent(lostShare, 0)}`] : []),
    ...(credits.gte(1) ? [`+${wholeNumber(credits)} ₡`] : []),
    ...(threatAfter === threatBefore ? [] : [`угроза ${threatBefore} → ${threatAfter}`]),
  ];
  const title = lostShare >= 1 ? 'Волна разбила корпус' : isCleanWave(lostShare) ? 'Волна отбита без потерь' : 'Волна отбита';
  return { type: lostShare >= 1 ? 'warning' : 'info', title, message: details.join(' · '), section: 'combat', routine: true, read: true };
}

/** Плашку показывают только у свежего (FRESH_MS в Toasts): запись минутной давности ложится в журнал молча. */
const QUIET_MS = 60_000;

/**
 * Рассказ об отлучке — в журнал: окно закрывают и второй раз не откроют (bigplan 77). Туда же, без плашек, — всё, что
 * закончилось без игрока: двадцать «Улучшение завершено» разом закрывали окно, где то же самое уже сказано. Сам рассказ — прочитанный: он только что был на экране.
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
  return keepNotices([{ id: `away_${now}`, type: 'info', ...notice, timestamp: at, read: true }, ...quiet]);
}

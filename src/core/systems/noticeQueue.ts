/**
 * ОЧЕРЕДЬ ПЛАШЕК: что на экране, что ждёт, что уже показано (bigplan 77).
 *
 * Срок шёл от ПОЯВЛЕНИЯ сообщения, а не от показа. На телефоне место одно: сигнал занимал его на пятнадцать секунд, и
 * отказ «Построить нельзя» за это время истекал, ни разу не показавшись, — нажатие выглядело сломанным. Теперь у каждого
 * свой счёт времени НА ЭКРАНЕ, а вытесненное важным доживает своё потом.
 *
 * Ждать без конца тоже нельзя: «Атака на базу» через две минуты — уже неправда. Не дождавшееся места уходит непоказанным,
 * и прочитать его можно в «Журнале» — там оно и считается пропущенным.
 */

export interface QueueItem {
  key: string;
  /** Меньше — важнее. */
  priority: number;
  at: number;
  /** Сколько стоит на экране; null — пока не нажмут или не закроют. */
  showMs: number | null;
  /** Сколько готово ждать места; нет — сколько угодно. */
  waitMs?: number;
  /** Одинаковые по смыслу: пять нажатий на занятую клетку — один отказ, а не пять подряд. */
  same?: string;
}

export interface QueueState {
  at: number;
  /** Сколько каждый простоял на экране и сколько прождал, мс. */
  shown: Readonly<Record<string, number>>;
  waited: Readonly<Record<string, number>>;
  /** Своё отстояли, не дождались или уступили такому же: больше не показываем. */
  done: readonly string[];
  visible: readonly string[];
  waiting: number;
}

export const EMPTY_QUEUE: QueueState = { at: 0, shown: {}, waited: {}, done: [], visible: [], waiting: 0 };

/** Простоявшее столько считаем прочитанным. */
export const NOTICE_READ_MS = 1_000;
/** Скрытая вкладка будит таймер раз в минуту: это время сообщения никто не видел. */
const MAX_STEP_MS = 1_000;
/** Бессрочное уступает место новым, когда его уже заметили: на телефоне оно одно закрыло бы собой тревогу. */
export const STICKY_LEAD_MS = 12_000;
const STICKY_PRIORITY = 9;

/** Сколько держать текст: короткий — столько же, сколько раньше, длинный — пока его успевают прочесть. */
export const readingMs = (text: string, atLeast: number): number =>
  Math.min(14_000, Math.max(atLeast, 1_500 + text.length * 55));

export function stepQueue(
  prev: QueueState,
  items: readonly QueueItem[],
  { now, slots, paused = false, held = null }: {
    now: number;
    slots: number;
    /** Вкладку не видно: время стоит. */
    paused?: boolean;
    /** Это сообщение читают: раскрыли или навели мышь. */
    held?: string | null;
  },
): QueueState {
  const elapsed = paused || prev.at === 0 ? 0 : Math.min(MAX_STEP_MS, Math.max(0, now - prev.at));
  const wasVisible = new Set(prev.visible);
  const wasDone = new Set(prev.done);
  const shown: Record<string, number> = {};
  const waited: Record<string, number> = {};
  const done: string[] = [];
  const alive: QueueItem[] = [];

  // Из одинаковых живёт последнее: прежнее оно и повторяет.
  const latest = new Map<string, QueueItem>();
  for (const item of items) {
    if (!item.same || wasDone.has(item.key)) continue;
    const other = latest.get(item.same);
    if (!other || item.at >= other.at) latest.set(item.same, item);
  }

  for (const item of items) {
    const { key, showMs, waitMs, same } = item;
    shown[key] = (prev.shown[key] ?? 0) + (wasVisible.has(key) && key !== held ? elapsed : 0);
    waited[key] = (prev.waited[key] ?? 0) + (wasVisible.has(key) ? 0 : elapsed);
    const over = showMs !== null && shown[key] >= showMs;
    // Уже показанное своё достоит: срок ожидания — только для тех, кого не видели ни разу.
    const late = waitMs !== undefined && shown[key] === 0 && waited[key] >= waitMs;
    const repeated = same !== undefined && !wasDone.has(key) && latest.get(same) !== item;
    if (wasDone.has(key) || over || late || repeated) done.push(key);
    else alive.push(item);
  }

  const rank = (item: QueueItem) => (item.showMs === null && shown[item.key] >= STICKY_LEAD_MS ? STICKY_PRIORITY : item.priority);
  // Важнее — выше; при равной важности — новее выше: ответ на нажатие не ждёт, пока дочитают прошлый.
  alive.sort((a, b) => rank(a) - rank(b) || b.at - a.at);
  const visible = alive.slice(0, Math.max(0, slots)).map((item) => item.key);
  return { at: now, shown, waited, done, visible, waiting: alive.length - visible.length };
}

/** Кого игрок уже прочёл — чтобы «Журнал» не звал за тем, что было на экране. */
export const readKeys = (queue: QueueState): string[] =>
  Object.keys(queue.shown).filter((key) => queue.shown[key] >= NOTICE_READ_MS);

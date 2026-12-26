/**
 * Карта дня (Scens/19, этап 7) — константы клиента. Те же числа лежат в server/daily.js:
 * сервер проверяет свои, клиент показывает свои; разойдутся — тест на сервере не поймает,
 * поэтому менять парой.
 */

/** Сколько минут забега идёт в зачёт. */
export const DAILY_RUN_MINUTES = 30;
export const DAILY_RUN_MS = DAILY_RUN_MINUTES * 60_000;
/** Имя слота карты дня — по нему панель находит уже созданный слот. */
export const dailySlotName = (day: string) => `Карта дня ${day}`;
/** Слот забега любого дня, не только сегодняшнего: выход не должен увести во вчерашний забег. */
export const isDailySlotName = (name: string) => /^Карта дня \d{4}-\d{2}-\d{2}$/.test(name);

/**
 * Куда «Вернуться в основную игру»: последний сыгранный слот, кроме текущего и слотов карты дня.
 * Сервер отдаёт слоты уже по убыванию last_played_at, поэтому первый подходящий и есть основной.
 * null — обычной игры нет (игрок удалил все слоты, кроме забегов).
 */
export function pickMainSlot<T extends { id: number; name: string }>(slots: readonly T[], currentSlotId: number | null | undefined): T | null {
  return slots.find((s) => s.id !== currentSlotId && !isDailySlotName(s.name)) ?? null;
}

/** Дата карты дня по-русски: сервер присылает «2026-12-24», а везде в игре «24.12.2026». */
export const dailyDateText = (day: string): string => day.split('-').reverse().join('.');

/** «25 декабря»: в самом разделе год не нужен — карта живёт сутки. */
export const dailyDayText = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });

export type DailyRunPhase =
  /** Обычная партия, забега нет. */
  | 'none'
  /** Идут тридцать минут зачёта. */
  | 'running'
  /** Время вышло, счёт ещё не принят сервером. */
  | 'sending'
  /** Счёт отправлен: дальше — новая попытка или домой. */
  | 'done';

/**
 * Что с забегом сейчас — по самой партии, без сервера (bigplan 71): часы и пик обязаны быть на
 * экране с первой секунды, а не после ответа таблицы результатов.
 */
export function dailyRunPhase(
  run: { day: string | null; startedAt: number; submittedScore: number | null },
  now: number,
): { phase: DailyRunPhase; leftMs: number } {
  if (run.day === null) return { phase: 'none', leftMs: 0 };
  if (run.submittedScore !== null) return { phase: 'done', leftMs: 0 };
  const leftMs = Math.max(0, run.startedAt + DAILY_RUN_MS - now);
  return { phase: leftMs > 0 ? 'running' : 'sending', leftMs };
}

/** Строка о награде в разделе. Старый сервер о ней молчит — молчим и мы. */
export function dailyRewardText(reply: { reward?: number; mine?: { rewarded?: boolean } | null } | null): string | null {
  if (reply?.reward === undefined) return null;
  if (reply.mine?.rewarded) return 'Награда за сегодня уже отправлена в основную игру. За место в таблице ничего не дают.';
  if (reply.reward <= 0) return 'Награды нет — только место в таблице.';
  return `Первый забег за сутки приносит ${reply.reward} влияния в основную игру. За место в таблице ничего не дают.`;
}

/** Что сказать игроку, когда сервер ответил на счёт. null — повторим сами, говорить рано. */
export function dailySubmitText(
  day: string,
  score: string,
  reply: { ok: boolean; error?: string; mine?: { rank: number } | null; participants?: number; granted?: number },
): { ok: boolean; text: string } | null {
  if (reply.ok) {
    const place = reply.mine ? ` Место ${reply.mine.rank} из ${reply.participants ?? reply.mine.rank}.` : '';
    const reward = reply.granted ? ` В основную игру отправлено ${reply.granted} влияния.` : '';
    return { ok: true, text: `Карта дня: ${DAILY_RUN_MINUTES} минут вышли, пик ${score} ₡/с отправлен.${place}${reward}` };
  }
  if (reply.error === 'DAY_CLOSED') {
    return { ok: false, text: `Карта дня за ${dailyDateText(day)} уже закрыта — этот забег в таблицу не попал.` };
  }
  if (reply.error === 'BAD_SCORE') {
    return { ok: false, text: 'Карта дня: сервер не принял результат этого забега. Можно начать новую попытку.' };
  }
  return null;
}

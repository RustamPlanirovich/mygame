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

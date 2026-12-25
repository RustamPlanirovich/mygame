/**
 * СИГНАЛ И СОБЫТИЕ ПОСЛЕ ОТЛУЧКИ (bigplan 77).
 *
 * Оба срока — на часах, и после ночи они давно прошли: первый же шаг выдавал сигнал и событие разом, под окном
 * «С возвращением!», где на них не нажать. Из тринадцати сигналов один ловили, остальные сгорали так.
 *
 * Просрочено больше минуты — значит, никто не играл: даём осмотреться и назначаем заново.
 */
const AWAY_MS = 60_000;
const SETTLE_MIN_MS = 60_000;
const SETTLE_MAX_MS = 120_000;

/** Новый срок, если старый прошёл без игрока; null — срок в силе. */
export const dueAfterAway = (dueAt: number, now: number, random: () => number = Math.random): number | null =>
  now - dueAt > AWAY_MS ? now + SETTLE_MIN_MS + random() * (SETTLE_MAX_MS - SETTLE_MIN_MS) : null;

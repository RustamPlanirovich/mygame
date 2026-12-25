/**
 * СКОЛЬКО ИГРОКА НЕ БЫЛО — ПО ЧАСАМ СЕРВЕРА (bigplan 77).
 *
 * ЧТО БЫЛО СЛОМАНО. Отсутствие считали по часам компьютера: перевёл их на час вперёд — база отработала час, перевёл
 * назад и снова вперёд — отработала ещё. Тем же ходом достраивались здания и возвращалась экспедиция.
 *
 * КАК ТЕПЕРЬ. Вкладка по-прежнему замечает разрыв сама — сервер о закрытой крышке не знает, — но это только долг:
 * «по моим часам прошло столько». Настоящее время приносит ответ сервера: насколько за разрыв съехали часы
 * компьютера, настолько долг неверен. До ответа не начисляется ничего, а сроки базы стоят на месте (timeShift.ts).
 *
 * СО ЗНАКОМ. Часы переводят и назад, поэтому долг бывает отрицательным: он уравнивает будущую разницу часов.
 *
 * ПОСЧИТАННОЕ ВРЕМЯ (`simulated`) копится отдельно и едет в сейв. По нему видно, какую часть времени после последней
 * записи на сервер партия успела прожить: часы для этого не годятся — их могли перевести и между записью и снимком.
 */

export interface AwayClock {
  /** Не посчитанное игрой время по часам компьютера, мс. Со знаком. */
  owedMs: number;
  /** Часы компьютера минус часы сервера: сейчас и когда долг закрывали в последний раз. null — сервер времени не назвал. */
  offset: number | null;
  settledOffset: number | null;
  /** Сервер отвечал уже после последнего разрыва. */
  fresh: boolean;
  /** Номер последнего разрыва: ответ на вопрос, заданный до него, о нём ничего не знает. */
  gaps: number;
  /** Сколько времени прожила партия: шаги и зачтённые отлучки, мс. */
  simulated: number;
}

export const createAwayClock = (): AwayClock => ({
  owedMs: 0, offset: null, settledOffset: null, fresh: false, gaps: 0, simulated: 0,
});

/** Часы этой вкладки. */
export const awayClock = createAwayClock();

/** Партия прожила ещё столько. МУТИРУЕТ. */
export const noteSimulated = (clock: AwayClock, ms: number): void => {
  if (ms > 0) clock.simulated += ms;
};

/** Вкладка обнаружила разрыв: этого времени игра не считала. МУТИРУЕТ. */
export function noteGap(clock: AwayClock, ms: number): void {
  if (!Number.isFinite(ms) || ms === 0) return;
  clock.owedMs += ms;
  clock.gaps++;
  clock.fresh = false;
}

/** Вопрос серверу: когда и после какого разрыва задан. */
export interface TimeAsk {
  at: number;
  gaps: number;
}
export const askTime = (clock: AwayClock, now: number): TimeAsk => ({ at: now, gaps: clock.gaps });

/**
 * Сервер назвал своё время. МУТИРУЕТ.
 *
 * Ответ шёл неизвестно сколько — у сейва на медленной сети это минуты, — поэтому известен лишь промежуток, где лежит
 * разница часов. Прежняя в него попадает — значит, часы не трогали, и она остаётся как есть.
 */
export function noteServerTime(clock: AwayClock, serverNow: unknown, ask: TimeAsk, now: number): void {
  if (typeof serverNow !== 'number' || !(serverNow > 0) || ask.gaps !== clock.gaps) return;
  const low = Math.min(ask.at, now) - serverNow;
  const high = Math.max(ask.at, now) - serverNow;
  clock.offset = clock.offset === null ? (low + high) / 2 : Math.max(low, Math.min(high, clock.offset));
  // Дальше эта отметка двигается только вместе с долгом. Подтягивать её при каждом ответе нельзя: ответ, пришедший
  // между переводом часов и кадром, который его заметит, сделал бы лишний час законным.
  clock.settledOffset ??= clock.offset;
  clock.fresh = true;
}

/** Известно ли, сколько прошло: сервер ответил после разрыва — или времени не называет вовсе (прежняя сборка сервера). */
export const canSettle = (clock: AwayClock): boolean => clock.offset === null || clock.fresh;

/** Закрыть долг и вернуть, сколько прошло на самом деле, мс. МУТИРУЕТ. */
export function settleGap(clock: AwayClock): number {
  const drift = (clock.offset ?? 0) - (clock.settledOffset ?? 0);
  const real = Math.max(0, clock.owedMs - drift);
  clock.owedMs = 0;
  clock.settledOffset = clock.offset;
  return real;
}

/** Другая партия на странице: долг прежней к ней не относится. МУТИРУЕТ. */
export function restartClock(clock: AwayClock, simulated: number): void {
  clock.owedMs = 0;
  clock.settledOffset = clock.offset;
  clock.simulated = simulated;
}

/** Меньшее расхождение часов — обычная неточность, поправлять из-за него нечего. */
const SKEW_MS = 5 * 60_000;

/**
 * Время, которому можно верить: календарь наград не должен листаться переводом часов. Часовой пояс остаётся
 * игрока — день у него начинается в его полночь.
 */
export function trustedNow(clock: AwayClock, now: number): number {
  return clock.offset !== null && Math.abs(clock.offset) > SKEW_MS ? now - clock.offset : now;
}

// ============================================================================
// ЗАГРУЗКА СЕЙВА
// ============================================================================

/** Отметки времени в payload сейва. */
export interface SaveMarks {
  savedAt: number;
  writtenAt: number;
  /** Нет у сейвов прежних сборок. */
  simulated: number | null;
}

export function readSaveMarks(data: unknown): SaveMarks {
  const raw = (data ?? {}) as Record<string, unknown>;
  const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);
  const savedAt = number(raw.savedAt) || number(raw.lastTick);
  const simulated = raw.simulated;
  return {
    savedAt,
    writtenAt: number(raw.writtenAt) || savedAt,
    simulated: typeof simulated === 'number' && Number.isFinite(simulated) && simulated >= 0 ? simulated : null,
  };
}

export interface LoadedAway {
  /** Сколько партия не жила, мс. */
  awayMs: number;
  /** На сколько сдвинуть её сроки: часы компьютера с тех пор ушли или это другой компьютер. */
  shiftMs: number;
}

/** Меньше — дорога ответа, а не перевод часов. */
const SHIFT_NOISE_MS = 5_000;

/**
 * Сколько не жила партия, которую открывают.
 *
 * @param idleMs сколько прошло на сервере с последней записи строки; null — сервер не назвал
 * @param row отметки строки на сервере
 * @param snapshot отметки локального снимка, если открывают его: он продолжает эту строку
 */
export function awayOnLoad(input: { idleMs: number | null; row: SaveMarks | null; snapshot: SaveMarks | null; now: number }): LoadedAway {
  const { idleMs, row, snapshot, now } = input;
  const data = snapshot ?? row;
  if (!data || data.savedAt <= 0) return { awayMs: 0, shiftMs: 0 };
  // Старый сервер или партия, которой на нём ещё нет: остаются часы компьютера.
  if (idleMs === null || !row) return { awayMs: Math.max(0, now - data.savedAt), shiftMs: 0 };

  const idle = Math.max(0, idleMs);
  let awayMs = idle;
  if (snapshot) {
    const lived = snapshot.simulated !== null && row.simulated !== null
      ? snapshot.simulated - row.simulated
      : snapshot.savedAt - row.writtenAt;
    awayMs = Math.max(0, idle - Math.max(0, lived));
  } else {
    // Прежние сборки сдвигали savedAt назад, пока игрок не забрал добычу: этот долг ещё не оплачен.
    awayMs += Math.max(0, row.writtenAt - row.savedAt);
  }
  // Каким было бы «сейчас», если бы часы никто не трогал.
  const expected = Math.max(data.writtenAt, row.writtenAt + idle);
  const shiftMs = now - expected;
  return { awayMs, shiftMs: Math.abs(shiftMs) < SHIFT_NOISE_MS ? 0 : shiftMs };
}

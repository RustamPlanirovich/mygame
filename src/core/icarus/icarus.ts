/**
 * ДВИЖОК РЕПЛИК ИКАРА (Scens/15-Новый-сценарий.md, §2).
 *
 * Чистая функция выбора: состояние игры + что уже сказано + время → одна реплика или
 * ничего. Ни таймеров, ни подписок, ни побочек — всё это снаружи, в игровом цикле.
 * Так выбор реплики проверяется тестом, а не наблюдением за экраном.
 *
 * ПОЧЕМУ РОВНО ОДНА РЕПЛИКА ЗА ВЫЗОВ
 * Пачка сработавших условий, вываленная разом, — это ровно то модальное окно, от
 * которого мы уходим, только в логе. ИКАР говорит по одной строке и с паузой.
 */

import type { GameState } from '../gameTypes';
import { ICARUS_LINES, PROLOGUE_LINES, type IcarusChannel, type IcarusLine } from './lines';

/**
 * Плотность речи. Три позиции, а не вкл/выкл: выключив ИКАРа совсем, игрок теряет
 * сюжет и уже не возвращается, поэтому «выкл» здесь не предусмотрено вовсе.
 */
export type IcarusVerbosity = 'all' | 'new' | 'critical';

const CHANNELS_BY_VERBOSITY: Record<IcarusVerbosity, readonly IcarusChannel[]> = {
  all: ['critical', 'system', 'flavor'],
  new: ['critical', 'system'],
  critical: ['critical'],
};

/**
 * Пауза между объяснениями. Было 12 секунд: новая глава начиналась с рынка, контрактов, влияния и культуры за 38
 * секунд, и дочитать не успевали ни одного (bigplan 77).
 */
export const MIN_GAP_MS = 75_000;

/** Пауза перед новостью и важным, но не срочным: открылся раздел, пройдена глава, жила на исходе. */
export const NEWS_GAP_MS = 20_000;

/** Сколько реплика ждёт после предыдущей. Тревога не ждёт: угроза не стоит в очереди. */
function gapBefore(line: IcarusLine): number {
  if (line.channel === 'critical') return line.alarm ? 0 : NEWS_GAP_MS;
  return line.news ? NEWS_GAP_MS : MIN_GAP_MS;
}

/** Пауза между репликами пролога — он должен читаться, а не мелькать. */
export const PROLOGUE_GAP_MS = 3_500;

export interface IcarusSelection {
  line: IcarusLine;
  /** Реплика пролога: цикл проигрывает их подряд, не дожидаясь условий. */
  isPrologue: boolean;
}

export interface IcarusSelectInput {
  state: GameState;
  /** id → когда сказана (мс). Реплика без cooldownSec, попавшая сюда, больше не звучит. */
  said: Readonly<Record<string, number>>;
  nowMs: number;
  verbosity: IcarusVerbosity;
  /** Когда ИКАР говорил в последний раз. 0 — ещё не говорил. */
  lastSpokeAt: number;
}

/**
 * Безопасный вызов условия.
 *
 * Условия — авторские данные, и они читают состояние глубоко (`state.politics.activePolicies`
 * и т.п.). Одна опечатка в одном условии не должна лишать игрока ВСЕХ реплик: без этой
 * обёртки первое же упавшее условие роняло выбор целиком, и голос ИКАРа замолкал навсегда.
 * То же правило уже действует для цепочки целей (constants/scenario.ts) и для фрагментов
 * архива.
 */
function safe(predicate: ((state: GameState) => boolean) | undefined, state: GameState): boolean {
  if (!predicate) return false;
  try {
    return predicate(state) === true;
  } catch (e) {
    console.warn('[icarus] условие реплики упало:', e);
    return false;
  }
}

/** Под этим ключом в `said` лежит, когда состояние реплики сменилось и её снова можно сказать. */
const rearmKey = (lineId: string): string => `${lineId}:rearm`;

const subjectKey = (lineId: string, subject: string): string => `${lineId}:${subject}`;

/** О чём реплика ещё не говорила. Реплика без предметов — пустой список. */
export function freshSubjects(line: IcarusLine, state: GameState, said: Readonly<Record<string, number>>): string[] {
  try {
    return (line.subjects?.(state) ?? []).filter((subject) => said[subjectKey(line.id, subject)] === undefined);
  } catch (e) {
    console.warn('[icarus] предмет реплики не определён:', e);
    return [];
  }
}

/** Ключи `said` прозвучавшей реплики: она сама и всё, о чём она сказала. */
export const saidKeys = (line: IcarusLine, subjects: readonly string[]): string[] => [
  line.id,
  ...subjects.map((subject) => subjectKey(line.id, subject)),
];

/** Прозвучит ли реплика ещё раз: либо не звучала, либо кулдаун истёк — и состояние успело смениться. */
function isReady(line: IcarusLine, said: Readonly<Record<string, number>>, nowMs: number): boolean {
  const saidAt = said[line.id];
  if (saidAt === undefined) return true;
  if (line.cooldownSec === undefined) return false;
  if (line.rearm && !(said[rearmKey(line.id)] >= saidAt)) return false;
  return nowMs - saidAt >= line.cooldownSec * 1000;
}

/**
 * Ключи `said`, которые пора отметить текущим временем: состояние прозвучавших реплик сменилось.
 * Живут рядом со сказанным, а не отдельным полем: в сейве это тот же словарь «ключ → время».
 */
export function rearmedKeys(state: GameState, said: Readonly<Record<string, number>>): string[] {
  return ICARUS_LINES.filter((line) => {
    const saidAt = said[line.id];
    return line.rearm && saidAt !== undefined && !(said[rearmKey(line.id)] >= saidAt) && safe(line.rearm, state);
  }).map((line) => rearmKey(line.id));
}

/**
 * Совет уже исполнен — звать туда же незачем. «Объяснять уже нечего» (`obsolete`) — то же самое: реплика, которую
 * сейчас не сказали бы, не должна и стоять над картой. Реплики без этих условий кнопку сохраняют.
 */
export function isAdviceSettled(lineId: string, state: GameState): boolean {
  const line = ICARUS_LINES.find((l) => l.id === lineId) ?? PROLOGUE_LINES.find((l) => l.id === lineId);
  return safe(line?.settled, state) || safe(line?.obsolete, state);
}

type SaidEntry = GameState['icarus']['log'][number];

/** Глубже в лог не ищем: тревога, поверх которой прозвучало столько реплик, давно прочитана. */
const ALARM_LOOKBACK = 10;

/**
 * Реплика, которую строка над картой держит целиком: последняя тревога, чья причина не ушла, а в прологе — сама
 * его реплика. `null` — раскрывать нечего, хватит одной строки (bigplan 73).
 */
export function standingEntry(log: readonly SaidEntry[], state: GameState): SaidEntry | null {
  for (const entry of log.slice(-ALARM_LOOKBACK).reverse()) {
    if (safe(ICARUS_LINES.find((line) => line.id === entry.id)?.alarm, state)) return entry;
  }
  const last = log[log.length - 1];
  const prologue = last && PROLOGUE_LINES.find((line) => line.id === last.id);
  return prologue && !safe(prologue.settled, state) ? last : null;
}

/** Реплика носителя в прологе начинается с тире: подписать её «ИКАР» — приписать ему чужие слова. */
export function spokenBy(entry: Pick<SaidEntry, 'speaker' | 'text'>): { name: string; text: string } {
  if (entry.speaker) return { name: entry.speaker, text: entry.text };
  return entry.text.startsWith('—') ? { name: 'Вы', text: entry.text.replace(/^—\s*/, '') } : { name: 'ИКАР', text: entry.text };
}

/**
 * Реплики, которые больше не нужно говорить: игрок разобрался сам.
 * Возвращаются отдельно, чтобы вызывающий пометил их сказанными БЕЗ показа.
 */
export function obsoleteLines(
  state: GameState,
  said: Readonly<Record<string, number>>
): IcarusLine[] {
  return ICARUS_LINES.filter(
    (line) => said[line.id] === undefined && safe(line.obsolete, state)
  );
}

/**
 * Следующая реплика — или `null`, если ИКАР молчит.
 *
 * Порядок решений:
 *   1. пролог, если он ещё не досказан, — строго по order и со своей паузой;
 *   2. иначе: фильтр по плотности → готовности → условию, и первая по списку, чья пауза уже прошла.
 * Внутри ICARUS_LINES порядок массива и есть приоритет, поэтому угрозы стоят выше
 * объяснений: при одновременном срабатывании звучит то, что важнее.
 */
export function selectIcarusLine(input: IcarusSelectInput): IcarusSelection | null {
  const { state, said, nowMs, verbosity, lastSpokeAt } = input;

  const nextPrologue = [...PROLOGUE_LINES]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .find((line) => said[line.id] === undefined);

  if (nextPrologue) {
    if (lastSpokeAt > 0 && nowMs - lastSpokeAt < PROLOGUE_GAP_MS) return null;
    return { line: nextPrologue, isPrologue: true };
  }

  const allowed = CHANNELS_BY_VERBOSITY[verbosity] ?? CHANNELS_BY_VERBOSITY.new;
  const candidates = ICARUS_LINES.filter(
    (line) =>
      allowed.includes(line.channel) &&
      isReady(line, said, nowMs) &&
      !safe(line.obsolete, state) &&
      safe(line.when, state) &&
      (!line.subjects || freshSubjects(line, state, said).length > 0)
  );
  if (candidates.length === 0) return null;

  // Критическое — раньше прочего. Свою паузу выдерживает каждая: короткую — новость, длинную — объяснение.
  const silence = lastSpokeAt > 0 ? nowMs - lastSpokeAt : Infinity;
  const due = candidates.filter((line) => silence >= gapBefore(line));
  const line = due.find((candidate) => candidate.channel === 'critical') ?? due[0];
  return line ? { line, isPrologue: false } : null;
}

/**
 * Пометить пролог прозвучавшим, ничего не показывая.
 *
 * Нужно при загрузке сейва, сделанного ДО появления ИКАРа: у такого сейва пустой `said`,
 * и без этого игрок с развитой базой внезапно услышал бы «энергии — на пару построек».
 * Пролог — про первые секунды забега, и для чужого забега он ложь.
 */
export function markPrologueSeen(
  said: Readonly<Record<string, number>>,
  nowMs: number
): Record<string, number> {
  const next = { ...said };
  for (const line of PROLOGUE_LINES) {
    if (next[line.id] === undefined) next[line.id] = nowMs;
  }
  return next;
}

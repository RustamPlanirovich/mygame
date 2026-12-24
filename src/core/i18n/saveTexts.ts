/**
 * СЛОВА ОКНА «СОХРАНЕНИЯ» (bigplan 73): что за партия и когда записана.
 *
 * Копии отличались только названием и датой с годом, а игры — ничем: какая из трёх прошла дальше, было не понять, и
 * открывали их наугад. Числа приходят с сервера (server/save-summary.js), и любого из них может не быть.
 */
import { dailyDateText, isDailySlotName } from '../constants/daily';
import { D, formatNumber } from '../math/format';
import { plural } from './plural';
import { wholeNumber } from './rewardLabel';

/** Сводка записанной партии. null — в сейве этого нет: старая версия или правленый файл. */
export interface PartySummary {
  chapter: number | null;
  buildings: number | null;
  credits: string | null;
  qp: number | null;
  sandbox: boolean;
}

export const buildingsText = (n: number): string => `${n} ${plural(n, 'здание', 'здания', 'зданий')}`;

/**
 * «Глава 3 · 35 зданий · 96.54K ₡». Пустая строка — сказать нечего. `money: false` — для игр: там важнее, кто дальше
 * прошёл, и вместо кредитов идут QP.
 */
export function partyLine(summary: PartySummary | undefined, { money = true } = {}): string {
  if (!summary) return '';
  const { chapter, buildings, credits, qp, sandbox } = summary;
  return [
    sandbox ? 'Песочница' : chapter !== null && `Глава ${chapter}`,
    buildings !== null && buildingsText(buildings),
    money && credits !== null && `${D(credits).lt(1000) ? wholeNumber(credits) : formatNumber(D(credits))} ₡`,
    !money && !!qp && `${wholeNumber(qp)} QP`,
  ]
    .filter(Boolean)
    .join(' · ');
}

const DAY_MS = 86_400_000;
const midnight = (at: number): number => new Date(at).setHours(0, 0, 0, 0);

/** «сегодня, 20:05», «вчера, 19:55», «20.12, 18:30»; год — только когда он другой. */
export function whenText(at: string | number | null | undefined, now: number): string {
  const time = typeof at === 'number' ? at : Date.parse(at ?? '');
  if (!Number.isFinite(time)) return '';
  const date = new Date(time);
  const clock = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  // Округление: в сутках перевода часов их 23 или 25, и «вчера» съезжало бы на день.
  const days = Math.round((midnight(now) - midnight(time)) / DAY_MS);
  if (days === 0) return `сегодня, ${clock}`;
  if (days === 1) return `вчера, ${clock}`;
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  const day = date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', ...(sameYear ? {} : { year: 'numeric' }) });
  return `${day}, ${clock}`;
}

/** Для записей журнала: сегодняшняя — просто «21:51», остальные — с днём. */
export const clockText = (at: number, now: number): string => whenText(at, now).replace('сегодня, ', '');

/** Имя игры на экране. У забега дня в базе стоит «2026-12-24»: по нему раздел находит свою игру. */
export const gameTitle = (name: string): string =>
  isDailySlotName(name) ? `Карта дня ${dailyDateText(name.slice(-10))}` : name;

/** Почему сервер отложил версию. Обычная запись раз в час слов не требует. */
export const versionNote = (reason: string): string =>
  ({ takeover: 'до перехода в другую партию', overwrite: 'до перезаписи' })[reason] ?? '';

/** Имя новой копии: придумывать его ради одного нажатия не нужно, а поменять можно. */
export function copyName(chapter: number, now: number): string {
  const at = new Date(now);
  const day = at.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
  return `Глава ${chapter}, ${day} в ${at.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
}

/** Одно и то же и до первой записи, и после: списка сохранений может не быть, когда партия уже записана. */
export const NO_VERSIONS_TEXT = 'Пока некуда: версия откладывается раз в час игры. Перед рискованным шагом сделайте копию сами.';

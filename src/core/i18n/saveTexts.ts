/**
 * СЛОВА ОКНА «СОХРАНЕНИЯ» (bigplan 73): что за партия и когда записана.
 *
 * Копии отличались только названием и датой с годом, а игры — ничем: какая из трёх прошла дальше, было не понять, и
 * открывали их наугад. Числа приходят с сервера (server/save-summary.js), и любого из них может не быть.
 */
import { dailyDateText, isDailySlotName } from '../constants/daily';
import { D, formatNumber, formatTime } from '../math/format';
import { plural } from './plural';
import { wholeNumber } from './rewardLabel';

/** Партия из файла другой игры и сейф биржи (bigplan 77): одна причина на все кнопки, которые вносят. */
export const FILE_RUN_DEPOSIT_REFUSED =
  'Внести в сейф биржи нельзя: партия открыта из файла другой игры, и её склад посчитался бы дважды. Замок снимет первый престиж. Забрать своё из сейфа можно.';

/** То же в «Сохранениях» и в вопросе об открытии файла: там ещё ничего не вносят. */
export const FILE_RUN_NOTE =
  'Это партия из файла другой игры. Играть в неё можно, но вносить в сейф биржи — только после первого престижа: иначе её склад посчитался бы дважды.';

/** Сводка записанной партии. null — в сейве этого нет: старая версия или правленый файл. */
export interface PartySummary {
  chapter: number | null;
  buildings: number | null;
  credits: string | null;
  qp: number | null;
  /** Сколько наиграно. Нет — у партии на экране и у сервера старой сборки. */
  playedSeconds?: number | null;
  sandbox: boolean;
}

export const buildingsText = (n: number): string => `${n} ${plural(n, 'здание', 'здания', 'зданий')}`;

/**
 * «Глава 3 · 35 зданий · 96.54K ₡». Пустая строка — сказать нечего. `money: false` — для игр: там важнее, кто дальше
 * прошёл, и вместо кредитов идут QP. `full` — для прежних версий: у соседних глава, здания и ₡ часто одни и те же, а
 * отличаются они QP и наигранным временем (bigplan 77).
 */
export function partyLine(summary: PartySummary | undefined, { money = true, full = false } = {}): string {
  if (!summary) return '';
  const { chapter, buildings, credits, qp, sandbox, playedSeconds } = summary;
  return [
    sandbox ? 'Песочница' : chapter !== null && `Глава ${chapter}`,
    buildings !== null && buildingsText(buildings),
    money && credits !== null && `${D(credits).lt(1000) ? wholeNumber(credits) : formatNumber(D(credits))} ₡`,
    (!money || full) && !!qp && `${wholeNumber(qp)} QP`,
    full && !!playedSeconds && playedSeconds >= 60 && `наиграно ${formatTime(playedSeconds)}`,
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

/**
 * Почему сервер отложил версию. Обычная запись раз в час слов не требует. Причина у «Играть здесь» и у открытой копии была
 * одна на двоих, и по списку было не понять, что чем заменили (bigplan 77).
 */
const VERSION_NOTES: Record<string, string> = {
  other_tab: 'запись другой вкладки',
  overwrite: 'до перезаписи',
  prestige: 'до престижа',
  ascension: 'до вознесения',
  sandbox: 'до песочницы',
  sandbox_exit: 'до выхода из песочницы',
  restart: 'до нового забега',
  // Так до bigplan 77 писались и «Играть здесь», и открытая копия.
  takeover: 'до перехода в другую партию',
};
export const versionNote = (reason: string, detail?: string | null): string =>
  reason === 'open' ? `перед открытием ${detail || 'другой партии'}` : (VERSION_NOTES[reason] ?? '');

/** «25.12 в 19:12». В названиях, а их читают и через неделю: «сегодня» к тому времени было бы неправдой. */
function dayAtClock(at: number): string {
  const date = new Date(at);
  const day = date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
  return `${day} в ${date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
}

/** Имя новой копии: придумывать его ради одного нажатия не нужно, а поменять можно. */
export const copyName = (chapter: number, now: number): string => `Глава ${chapter}, ${dayAtClock(now)}`;

/** Копии, которые игра кладёт сама: партия этой вкладки, партия из файла и прежняя версия. */
export const tabCopyName = (now: number): string => `С этой вкладки, ${dayAtClock(now)}`;
export const fileCopyName = (now: number): string => `Из файла, ${dayAtClock(now)}`;
export const versionCopyName = (savedAt: string): string => `Версия ${dayAtClock(Date.parse(savedAt))}`;

/** «Игра 2», «Игра 3»: имя спрашивали пустым полем, и без него кнопка «Начать» молчала (bigplan 77). */
export function newGameName(taken: readonly string[]): string {
  let n = taken.length + 1;
  while (taken.includes(`Игра ${n}`)) n++;
  return `Игра ${n}`;
}

/**
 * «yggdrasil_Главная_глава-5_25.12.2026_19-22.json»: три файла с одной датой по Гринвичу было не различить. Двоеточий и
 * косых черт в именах файлов Windows не принимает.
 */
export function saveFileName(game: string, chapter: number, now: number): string {
  const at = new Date(now);
  const clock = at.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }).replace(':', '-');
  const parts = ['yggdrasil', game.replace(/[^\p{L}\p{N}.-]+/gu, '-').slice(0, 40), `глава-${chapter}`, at.toLocaleDateString('ru-RU'), clock];
  return `${parts.filter(Boolean).join('_')}.json`;
}

/** Одно и то же и до первой записи, и после: списка сохранений может не быть, когда партия уже записана. */
export const NO_VERSIONS_TEXT =
  'Пока некуда: версия откладывается раз в час игры и перед каждым престижем. Перед рискованным шагом сделайте копию сами.';

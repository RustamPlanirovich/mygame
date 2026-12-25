/**
 * ВРЕМЯ ПОСТРОЙКИ И УЛУЧШЕНИЯ ЗДАНИЙ (bigplan.md, пункты 18–19).
 *
 * Раньше здания ставились и улучшались мгновенно. Здесь — единственный источник правды о том,
 * СКОЛЬКО это должно занимать. Сам учёт времени (прогресс, остаток, готовность) живёт в общем
 * движке ./jobs.ts, которым пользуются и корабли, и мегаструктуры (bigplan.md, пункт 25).
 *
 * ПОЧЕМУ АБСОЛЮТНОЕ ВРЕМЯ, А НЕ НАКОПЛЕНИЕ ПРОГРЕССА
 * Задача хранит `startedAt` + `duration`, а не «сколько процентов набежало». Причина
 * практическая: игровой цикл крутится на requestAnimationFrame, который браузер глушит в
 * неактивной вкладке, а накопитель в тике ещё и обрезается по maxFrameTime. С накоплением
 * стройка замирала бы при сворачивании окна и «теряла» часть времени под нагрузкой.
 * С абсолютным временем стройка достраивается сама — в том числе за оффлайн, при загрузке сейва.
 *
 * ОТ ЧЕГО ЗАВИСИТ ВРЕМЯ
 * У зданий в каталоге нет поля tier, поэтому масштаб берём из того, что есть:
 *   1) суммарный объём baseCost — растёт от T1 к поздним зданиям на 3–4 порядка;
 *   2) число разных ресурсов в стоимости — сложность сборки (T1 — один ресурс, поздние — четыре);
 *   3) кривая обучения: чем больше зданий этого типа уже построено, тем быстрее следующее —
 *      иначе массовая застройка превращается в ожидание.
 * Диапазон осознанно узкий (секунды, не минуты): это idle-игра, а не градострой, и минутные
 * таймеры на каждое здание убивают темп.
 */

import Decimal from 'break_eternity.js';
import type { Building, ResourceType } from '../gameTypes';
import { isComplete, progressOf, remainingMs } from './jobs';
import { balanceNumber, tuneFields } from '../tuning/balance';

// ============================================================================
// ТИПЫ
// ============================================================================

export type TileJobKind = 'build' | 'upgrade';

/** Отложенная работа на клетке. Одна клетка — максимум одна работа. */
export interface TileJob {
  kind: TileJobKind;
  /** id здания: нужен для подписи в UI и для возврата стоимости при отмене. */
  buildingId: string;
  /** Date.now() на момент старта. */
  startedAt: number;
  /** Длительность в миллисекундах. */
  duration: number;
  /** Только для upgrade: уровень, который будет установлен по завершении. */
  targetLevel?: number;
  /** Что списали при старте — возвращается при отмене. Десятичные строки. */
  paidCost?: Partial<Record<ResourceType, string>>;
  /** Кредиты, списанные при старте. Десятичная строка; нет поля — кредитов не брали. */
  paidCredits?: string;
}

export type TileJobs = Record<string, TileJob>;

// ============================================================================
// БАЛАНС
// ============================================================================

export const CONSTRUCTION_BALANCE = {
  /** Постоянная часть: столько занимает даже самое простое здание. */
  BASE_SECONDS: 5,
  /** Вклад объёма стоимости: секунд на каждый порядок величины. */
  SECONDS_PER_COST_DECADE: 3,
  /** Вклад сложности: секунд за каждый дополнительный тип ресурса в стоимости. */
  SECONDS_PER_EXTRA_RESOURCE: 2.5,
  /** Границы времени постройки. */
  MIN_BUILD_SECONDS: 5,
  MAX_BUILD_SECONDS: 60,
  /** Кривая обучения: −1.5% за каждое уже построенное здание этого типа… */
  LEARNING_PER_BUILDING: 0.015,
  /** …но не быстрее чем в два раза. */
  MAX_LEARNING_DISCOUNT: 0.5,
  /** Улучшение дешевле полной постройки. */
  UPGRADE_FACTOR: 0.6,
  /** Каждый следующий уровень чуть дольше предыдущего. */
  UPGRADE_PER_LEVEL: 0.12,
  MIN_UPGRADE_SECONDS: 4,
  MAX_UPGRADE_SECONDS: 120,
};

/*
 * Все числа стройки правит администратор (редактор параметров, группа «Стройка»). Поля
 * становятся геттерами, поэтому формулы ниже читают правку в момент расчёта, а не копию,
 * снятую при загрузке модуля. Границы — чтобы ползунком нельзя было положить игру: нулевая
 * постройка превратила бы очередь в мгновенную, а часовая — в ожидание, которого idle-игра
 * не переживает.
 */
tuneFields(CONSTRUCTION_BALANCE, {
  prefix: 'construction',
  group: 'Стройка',
  section: 'Время постройки',
  fields: {
    BASE_SECONDS: { label: 'Постоянная часть времени постройки', unit: 'с', min: 0, max: 600, step: 0.5 },
    SECONDS_PER_COST_DECADE: { label: 'Секунд за каждый порядок цены', unit: 'с', min: 0, max: 120, step: 0.5 },
    SECONDS_PER_EXTRA_RESOURCE: {
      label: 'Секунд за каждый дополнительный ресурс в цене',
      unit: 'с',
      min: 0,
      max: 120,
      step: 0.5,
    },
    MIN_BUILD_SECONDS: { label: 'Минимальное время постройки', unit: 'с', min: 0.5, max: 600, step: 0.5 },
    MAX_BUILD_SECONDS: {
      label: 'Максимальное время постройки',
      hint: 'Не меньше минимального: иначе все здания строятся за максимум',
      unit: 'с',
      min: 1,
      max: 3600,
      step: 1,
    },
    LEARNING_PER_BUILDING: {
      label: 'Ускорение за каждое уже построенное здание этого типа',
      hint: 'Доля: 0.015 — на 1,5% быстрее за каждое',
      min: 0,
      max: 0.2,
      step: 0.001,
    },
    MAX_LEARNING_DISCOUNT: {
      label: 'Предел ускорения от опыта',
      hint: 'Доля от исходного времени: 0.5 — не быстрее чем вдвое',
      min: 0.05,
      max: 1,
      step: 0.01,
    },
  },
});
tuneFields(CONSTRUCTION_BALANCE, {
  prefix: 'construction',
  group: 'Стройка',
  section: 'Время улучшения',
  fields: {
    UPGRADE_FACTOR: { label: 'Улучшение относительно постройки', hint: '0.6 — 60% времени постройки', min: 0.05, max: 10, step: 0.05 },
    UPGRADE_PER_LEVEL: { label: 'Рост времени улучшения за уровень', hint: 'Доля: 0.12 — +12% за уровень', min: 0, max: 2, step: 0.01 },
    MIN_UPGRADE_SECONDS: { label: 'Минимальное время улучшения', unit: 'с', min: 0.5, max: 600, step: 0.5 },
    MAX_UPGRADE_SECONDS: { label: 'Максимальное время улучшения', unit: 'с', min: 1, max: 7200, step: 1 },
  },
});

/**
 * Во сколько раз дорожает каждый следующий шаг улучшения: цена шага — `baseCost × рост^уровень`.
 *
 * Одно число на улучшение (gameStore), откат уровня и расчёт вложенного при сносе руины
 * (demolition.ts): разъедься они — снос возвращал бы долю не от того, что игрок заплатил.
 */
export const UPGRADE_COST_GROWTH = balanceNumber({
  key: 'construction.upgrade_cost_growth',
  group: 'Стройка',
  section: 'Цена улучшения',
  label: 'Рост цены улучшения за уровень',
  hint: 'Множитель: 1.15 — каждый шаг на 15% дороже предыдущего',
  default: 1.15,
  min: 1,
  max: 3,
  step: 0.01,
});

/*
 * Скидка открытых процедурных галактик на улучшения (galaxyBonuses.ts, bigplan 73). Модульной переменной, как
 * множитель аккумуляторов в baseStorage.ts: цену шага спрашивают план улучшения, понижение, снос и инспектор,
 * и пропущенный аргумент в одном из них вернул бы игроку больше, чем он заплатил. Ставит её стор.
 */
let upgradeCostMult = 1;
export const setUpgradeCostMult = (mult: number) => {
  upgradeCostMult = Number.isFinite(mult) && mult > 0 ? mult : 1;
};
export const getUpgradeCostMult = (): number => upgradeCostMult;

/** Во сколько раз улучшение с уровня `level` дороже постройки: рост за уровень и скидка. */
export const upgradeCostFactor = (level: number): number =>
  Math.pow(UPGRADE_COST_GROWTH.get(), level) * upgradeCostMult;

/**
 * Доля цены улучшений, которую отдают понижение уровня и снос. Одно число на оба действия: снос отдавал
 * только постройку, и выгодный путь — сперва «Понизить» до первого уровня — игра не называла (bigplan 72).
 */
export const DOWNGRADE_REFUND_RATE = balanceNumber({
  key: 'construction.downgrade_refund_rate',
  group: 'Стройка',
  section: 'Цена улучшения',
  label: 'Возврат за улучшения при понижении и сносе',
  hint: 'Доля цены улучшений: 0.5 — половина. У выработанной шахты своя доля',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});

/**
 * Во сколько раз дороже каталога стройка в кредитах (аудит 12.2026, п. 72).
 *
 * Цена в ₡ стояла в каталоге и справке у всех 125 зданий, но при постройке не списывалась.
 * Множитель касается только ПОСТРОЙКИ: улучшения брали кредиты и раньше.
 */
export const BUILD_CREDIT_MULTIPLIER = balanceNumber({
  key: 'construction.build_credit_multiplier',
  group: 'Стройка',
  section: 'Цена постройки',
  label: 'Цена всех зданий в кредитах',
  hint: 'Множитель: 1 — цена из каталога, 0 — здания не стоят кредитов. Ресурсы в цене не меняет; одно здание — вкладка «Здания». Возврат при сносе считается от уплаченного, поэтому уже построенного правка не меняет',
  default: 1,
  min: 0,
  max: 100,
  step: 0.1,
});

/**
 * Сколько кредитов стоит СЛЕДУЮЩАЯ копия: растёт со счётчиком так же, как цена в ресурсах.
 *
 * @param costMultiplier политики и скидка престижа — тот же множитель, что у ресурсов
 */
export function buildCreditCost(
  building: Pick<Building, 'creditCost' | 'costFactor' | 'count'>,
  costMultiplier: number,
): Decimal {
  const share = BUILD_CREDIT_MULTIPLIER.get() * costMultiplier;
  if (!building.creditCost || !(share > 0)) return new Decimal(0);
  return building.creditCost.mul(Math.pow(building.costFactor, building.count)).mul(share);
}

// ============================================================================
// РАСЧЁТ ДЛИТЕЛЬНОСТИ
// ============================================================================

/**
 * Суммарный объём baseCost в «единицах» и число разных ресурсов.
 * Decimal здесь не нужен: стоимости зданий — обычные числа до ~1e5, а нам важен только порядок.
 */
function costProfile(building: Building): { total: number; distinct: number } {
  let total = 0;
  let distinct = 0;
  for (const amount of Object.values(building.baseCost)) {
    if (!amount) continue;
    const n = amount.toNumber();
    if (!Number.isFinite(n) || n <= 0) continue;
    total += n;
    distinct++;
  }
  if (building.creditCost) {
    // Кредиты не делают сборку сложнее, но объём учитываем — в другом масштабе.
    const c = building.creditCost.toNumber();
    if (Number.isFinite(c) && c > 0) total += c / 10;
  }
  return { total, distinct };
}

/**
 * Множитель кривой обучения по числу УЖЕ построенных зданий этого типа.
 * @param placedCount сколько таких зданий уже стоит (без учёта текущего)
 */
export function learningMultiplier(placedCount: number): number {
  const B = CONSTRUCTION_BALANCE;
  const raw = 1 - B.LEARNING_PER_BUILDING * Math.max(0, placedCount);
  return Math.max(B.MAX_LEARNING_DISCOUNT, raw);
}

/**
 * Сколько секунд строится здание.
 *
 * @param speedMultiplier внешнее ускорение (исследования, политики). 1 = без ускорения,
 *        0.5 = вдвое быстрее. Значения ≤ 0 игнорируются.
 */
export function buildDurationSeconds(
  building: Building,
  placedCount = 0,
  speedMultiplier = 1,
): number {
  const B = CONSTRUCTION_BALANCE;
  const { total, distinct } = costProfile(building);

  const volume = B.SECONDS_PER_COST_DECADE * Math.log10(Math.max(1, total));
  const complexity = B.SECONDS_PER_EXTRA_RESOURCE * Math.max(0, distinct - 1);

  let seconds = (B.BASE_SECONDS + volume + complexity) * learningMultiplier(placedCount);
  if (speedMultiplier > 0) seconds *= speedMultiplier;

  return clampSeconds(seconds, B.MIN_BUILD_SECONDS, B.MAX_BUILD_SECONDS);
}

/**
 * Сколько секунд занимает улучшение с `currentLevel` на `currentLevel + 1`.
 * Кривая обучения к улучшениям не применяется: она про повторяемость постройки.
 */
export function upgradeDurationSeconds(
  building: Building,
  currentLevel: number,
  speedMultiplier = 1,
): number {
  const B = CONSTRUCTION_BALANCE;
  const base = buildDurationSeconds(building, 0, 1);
  const level = Math.max(1, currentLevel);

  let seconds = base * B.UPGRADE_FACTOR * (1 + B.UPGRADE_PER_LEVEL * (level - 1));
  if (speedMultiplier > 0) seconds *= speedMultiplier;

  return clampSeconds(seconds, B.MIN_UPGRADE_SECONDS, B.MAX_UPGRADE_SECONDS);
}

function clampSeconds(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value * 10) / 10));
}

// ============================================================================
// СОСТОЯНИЕ ОЧЕРЕДИ
// ============================================================================

/*
 * Прогресс, остаток и готовность считает ОБЩИЙ движок (bigplan.md, пункт 25).
 * Держать здесь свою копию тех же трёх формул значило бы гарантировать, что однажды
 * они разойдутся с очередями кораблей и мегаструктур.
 */

/** Доля выполнения от 0 до 1. */
export function jobProgress(job: TileJob, now: number): number {
  return progressOf(job, now);
}

/** Сколько миллисекунд осталось (0, если уже готово). */
export function jobRemainingMs(job: TileJob, now: number): number {
  return remainingMs(job, now);
}

export function isJobComplete(job: TileJob, now: number): boolean {
  return isComplete(job, now);
}

/**
 * Ключи клеток, у которых работа завершилась к моменту `now`.
 *
 * Возвращает массив (обычно пустой), а не новый объект: вызывается каждый тик, и лишние
 * аллокации здесь напрямую бьют по FPS.
 */
export function collectCompletedJobs(jobs: TileJobs | undefined, now: number): string[] {
  if (!jobs) return [];
  let done: string[] | null = null;
  for (const key in jobs) {
    if (isJobComplete(jobs[key], now)) {
      if (!done) done = [];
      done.push(key);
    }
  }
  return done ?? [];
}

/** Есть ли хоть одна незавершённая работа. */
export function hasActiveJobs(jobs: TileJobs | undefined): boolean {
  if (!jobs) return false;
  for (const _key in jobs) return true;
  return false;
}

/**
 * Клетки, которые сейчас строятся или улучшаются, — они не должны производить.
 *
 * Возвращает ТОТ ЖЕ объект `tileDisabled`, если работ нет. Это не микрооптимизация:
 * кэш ставок производства в тике инвалидируется по ссылке на tileDisabled
 * (`productionRatesCache.tileDisabledRef !== state.grid.tileDisabled`), и новый объект
 * на каждом тике сбрасывал бы кэш 20 раз в секунду.
 */
export function effectiveDisabledTiles(
  tileDisabled: Record<string, boolean> | undefined,
  jobs: TileJobs | undefined,
): Record<string, boolean> {
  const base = tileDisabled ?? {};
  if (!hasActiveJobs(jobs)) return base;

  const merged: Record<string, boolean> = { ...base };
  for (const key in jobs) merged[key] = true;
  return merged;
}

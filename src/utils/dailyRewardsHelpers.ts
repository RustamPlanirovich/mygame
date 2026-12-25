import Decimal from 'break_eternity.js';
import type { DailyReward, DailyLoginState, TimeBasedReward, TimeBasedRewardsState } from '../core/gameTypes';
import { resourceLabel } from '../core/i18n/label';
import { tuneFields } from '../core/tuning/balance';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Числа одного дня календаря: по ним строится сама награда (Decimal). */
interface DailyRewardNumbers {
  credits: number;
  researchPoints: number;
  influence?: number;
  ore?: number;
  ice?: number;
  carbon?: number;
  steel?: number;
}

/** Ресурсы, которые бывают в календаре и контейнерах. */
const REWARD_RESOURCES = ['ore', 'ice', 'carbon', 'steel'] as const;

/**
 * Награды календаря по дням. Числа — параметры редактора (аудит 12.2026, п. 138): раньше
 * поменять их можно было только правкой кода.
 */
const DAILY_REWARD_NUMBERS: DailyRewardNumbers[] = [
  { credits: 5000, researchPoints: 100 },
  { credits: 10000, researchPoints: 200, influence: 10 },
  { credits: 20000, researchPoints: 400, ore: 5000, ice: 3000 },
  { credits: 35000, researchPoints: 700, influence: 25 },
  { credits: 50000, researchPoints: 1000, steel: 2000, carbon: 500 },
  { credits: 75000, researchPoints: 1500, influence: 50, ore: 10000, ice: 5000, carbon: 3000 },
  { credits: 100000, researchPoints: 2000, influence: 100 },
];

/** Середина разброса контейнера снабжения: сама награда — от 80 до 120% этих чисел. */
const CONTAINER_NUMBERS: DailyRewardNumbers = { credits: 5000, researchPoints: 100, ore: 1000, ice: 500 };

const REWARD_FIELDS = (title: string) => ({
  credits: { label: `${title}: кредиты`, unit: '₡', min: 0, max: 1e12, step: 1000 },
  researchPoints: { label: `${title}: очки исследований`, unit: 'очков', min: 0, max: 1e12, step: 100 },
  influence: { label: `${title}: влияние`, min: 0, max: 1e9, step: 5 },
  ore: { label: `${title}: ${resourceLabel('ore')}`, min: 0, max: 1e12, step: 100 },
  ice: { label: `${title}: ${resourceLabel('ice')}`, min: 0, max: 1e12, step: 100 },
  carbon: { label: `${title}: ${resourceLabel('carbon')}`, min: 0, max: 1e12, step: 100 },
  steel: { label: `${title}: ${resourceLabel('steel')}`, min: 0, max: 1e12, step: 100 },
});

DAILY_REWARD_NUMBERS.forEach((numbers, i) =>
  tuneFields(numbers, {
    prefix: `rewards.daily.day${i + 1}`,
    group: 'Награды',
    section: 'Ежедневные награды',
    fields: REWARD_FIELDS(`День ${i + 1}`),
  }),
);

tuneFields(CONTAINER_NUMBERS, {
  prefix: 'rewards.container',
  group: 'Награды',
  section: 'Контейнеры снабжения',
  fields: REWARD_FIELDS('Контейнер'),
});

/** Числа → награда. Нулевые и отсутствующие строки не попадают: «+0 льда» игроку не нужны. */
function buildReward(numbers: DailyRewardNumbers, multiplier = 1): DailyReward['rewards'] {
  const amount = (n: number) => new Decimal(multiplier === 1 ? n : Math.floor(n * multiplier));
  const resources: NonNullable<DailyReward['rewards']['resources']> = {};
  for (const res of REWARD_RESOURCES) {
    const n = numbers[res];
    if (n) resources[res] = amount(n);
  }
  return {
    credits: amount(numbers.credits),
    researchPoints: amount(numbers.researchPoints),
    ...(numbers.influence ? { influence: amount(numbers.influence) } : {}),
    ...(Object.keys(resources).length > 0 ? { resources } : {}),
  };
}

/**
 * Генерирует календарь наград на 7 дней
 */
export function generateDailyRewardsCalendar(): DailyReward[] {
  return DAILY_REWARD_NUMBERS.map((numbers, i) => ({
    day: i + 1,
    rewards: buildReward(numbers),
    claimed: false,
  }));
}

/**
 * Дата в формате YYYY-MM-DD, всегда по UTC: сутки меняются в один момент для всех и не
 * зависят от часового пояса устройства.
 */
export function getCurrentDateString(now: number = Date.now()): string {
  return new Date(now).toISOString().split('T')[0];
}

/**
 * Проверить, прошло ли время с последнего входа (новый день?)
 */
export function isNewDay(lastLoginDate: string, now: number = Date.now()): boolean {
  return getCurrentDateString(now) !== lastLoginDate;
}

/** Столько можно не заходить, не потеряв серию. */
const STREAK_GRACE_MS = 2 * DAY_MS;

/**
 * Продолжается ли серия: с прошлого захода прошло не больше двух суток (bigplan 77).
 *
 * Считали календарными днями по Гринвичу. Игрок в UTC+7, зашедший 25-го в шесть утра и 26-го в восемь, для игры был
 * 24-го и 26-го — серия сгорала, хотя он приходил каждый день. Двое суток от захода не зависят от пояса.
 *
 * В старом сейве времени захода нет, есть только дата: даём ей те же двое суток.
 */
export function checkStreakContinuity(
  { lastLoginDate, lastSeenAt }: Pick<DailyLoginState, 'lastLoginDate' | 'lastSeenAt'>,
  now: number = Date.now(),
): boolean {
  if (!lastLoginDate) return false;
  return lastSeenAt ? now - lastSeenAt <= STREAK_GRACE_MS : lastLoginDate >= getCurrentDateString(now - STREAK_GRACE_MS);
}

/** Сколько до следующего дня наград: он начинается в полночь по Гринвичу. */
export const untilNextDay = (now: number): number => DAY_MS - (now % DAY_MS);

/** Отметку о заходе обновляем не чаще: лишняя перерисовка панели раз в пять секунд ничего не даёт. */
const SEEN_STEP_MS = 5 * 60_000;

/** Игрок здесь. Без перемен — та же ссылка. */
const markSeen = (state: DailyLoginState, now: number): DailyLoginState =>
  Math.abs(now - (state.lastSeenAt ?? 0)) < SEEN_STEP_MS ? state : { ...state, lastSeenAt: now };

/**
 * Обновить состояние daily login при наступлении нового дня. В тот же день меняется только отметка о
 * заходе, и то раз в пять минут: функцию зовёт и таймер игрового цикла.
 */
export function updateDailyLogin(state: DailyLoginState, now: number = Date.now()): DailyLoginState {
  if (!isNewDay(state.lastLoginDate, now)) return markSeen(state, now);

  const streakContinues = checkStreakContinuity(state, now);
  const currentStreak = streakContinues ? state.currentStreak + 1 : 1;
  // Серия продолжается — следующий день цикла 1–7; прервалась — календарь с начала.
  const currentDay = streakContinues ? (state.currentDay % 7) + 1 : 1;

  /*
   * НАГРАДА НАСТУПИВШЕГО ДНЯ ВСЕГДА НЕ СОБРАНА (аудит 12.2026, п. 46). Отметки снимались
   * только при обрыве серии: на восьмой день подряд календарь возвращался на первый день со
   * всеми семью отметками, и самые верные игроки не получали больше ничего. Условие «собран
   * и уже позади», а не «сбросить при переходе 7→1», лечит и сейвы, застрявшие посреди
   * второго круга. На первом дне календарь строится заново — с ним приходят и правки чисел
   * из редактора.
   */
  const rewards =
    currentDay === 1
      ? generateDailyRewardsCalendar()
      : state.rewards.map((r) => (r.claimed && r.day >= currentDay ? { ...r, claimed: false } : r));

  return {
    ...state,
    rewards,
    currentStreak,
    longestStreak: Math.max(state.longestStreak, currentStreak),
    lastLoginDate: getCurrentDateString(now),
    lastSeenAt: now,
    totalLogins: state.totalLogins + 1,
    currentDay,
  };
}

/**
 * Генерировать новый time-based reward контейнер
 */
export function generateTimeBasedReward(id: string, availableAt: number): TimeBasedReward {
  // Случайные награды
  const randomMultiplier = 0.8 + Math.random() * 0.4; // 0.8 - 1.2

  return {
    id,
    name: 'Контейнер снабжения',
    availableAt,
    rewards: buildReward(CONTAINER_NUMBERS, randomMultiplier),
    collected: false,
  };
}

/**
 * Обновить контейнеры снабжения: добавить все, чьё время подошло, и убрать собранные.
 *
 * СКОЛЬКО ПОДОШЛО, СТОЛЬКО И ДОБАВЛЯЕТСЯ (аудит 12.2026, п. 48). Раньше за вызов прибавлялся
 * один контейнер, а вызов был один — при загрузке страницы: после двенадцати часов отсутствия
 * ждал один контейнер из двух. `lastCollectionTime` — начало текущего отсчёта: остаток
 * интервала переносится, а при полном запасе отсчёт стоит (см. collectContainer).
 *
 * Менять нечего — возвращается та же ссылка: функцию зовёт таймер, и новый объект раз в пять
 * секунд перерисовывал бы панель впустую.
 */
export function updateTimeBasedRewards(state: TimeBasedRewardsState, now: number): TimeBasedRewardsState {
  const waiting = state.containers.filter((c) => !c.collected);
  const free = state.maxStoredContainers - waiting.length;
  // Часы устройства перевели назад: отсчёт из будущего не дал бы контейнера, пока время не догонит.
  const since = Math.min(state.lastCollectionTime, now);
  const due = state.collectionInterval > 0 ? Math.floor((now - since) / state.collectionInterval) : 0;
  const add = Math.max(0, Math.min(free, due));

  if (add === 0 && waiting.length === state.containers.length && since === state.lastCollectionTime) return state;

  const fresh = Array.from({ length: add }, (_, i) => generateTimeBasedReward(`container_${now}_${i}`, now));
  return {
    ...state,
    containers: [...waiting, ...fresh],
    lastCollectionTime: add === 0 ? since : add === free ? now : since + add * state.collectionInterval,
  };
}

/**
 * Забрать контейнер. Если запас был полон, отсчёт до следующего начинается сейчас: полный
 * запас время не копит, иначе после ночи со сборами контейнеры сыпались бы один за другим.
 */
export function collectContainer(state: TimeBasedRewardsState, id: string, now: number): TimeBasedRewardsState {
  const wasFull = state.containers.filter((c) => !c.collected).length >= state.maxStoredContainers;
  return {
    ...state,
    containers: state.containers.map((c) => (c.id === id ? { ...c, collected: true } : c)),
    lastCollectionTime: wasFull ? now : state.lastCollectionTime,
  };
}

/**
 * Проверить, можно ли собрать награду за день
 */
export function canClaimDailyReward(state: DailyLoginState, day: number): boolean {
  const reward = state.rewards.find(r => r.day === day);
  if (!reward) return false;
  
  // Можно собрать если:
  // 1. Не собрана ещё
  // 2. Это текущий день в календаре
  return !reward.claimed && day === state.currentDay;
}

/**
 * Собрать награду за день
 */
export function claimDailyReward(state: DailyLoginState, day: number): DailyLoginState {
  if (!canClaimDailyReward(state, day)) return state;
  
  const rewards = state.rewards.map(r => 
    r.day === day ? { ...r, claimed: true } : r
  );
  
  return {
    ...state,
    rewards,
  };
}

/**
 * Получить время до следующего контейнера
 */
export function getTimeUntilNextContainer(state: TimeBasedRewardsState, now: number): number {
  const timeSinceLastCollection = now - state.lastCollectionTime;
  const remaining = state.collectionInterval - timeSinceLastCollection;
  return Math.max(0, remaining);
}

/**
 * Форматировать время до следующего контейнера
 */
export function formatTimeUntilNext(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  
  if (hours > 0) {
    const remainingMinutes = minutes % 60;
    return `${hours}ч ${remainingMinutes}м`;
  }
  if (minutes > 0) {
    const remainingSeconds = seconds % 60;
    return `${minutes}м ${remainingSeconds}с`;
  }
  return `${seconds}с`;
}

/** Несколько наград одной суммой — для «Забрать всё». */
export function sumRewards(list: readonly DailyReward['rewards'][]): DailyReward['rewards'] {
  const total: DailyReward['rewards'] = {};
  const resources: NonNullable<DailyReward['rewards']['resources']> = {};
  const add = (a: Decimal | undefined, b: Decimal) => (a ? a.add(b) : b);
  for (const reward of list) {
    for (const key of ['credits', 'researchPoints', 'influence'] as const) {
      if (reward[key]) total[key] = add(total[key], reward[key]);
    }
    for (const [id, amount] of Object.entries(reward.resources ?? {})) {
      const resource = id as keyof typeof resources;
      resources[resource] = add(resources[resource], amount);
    }
  }
  return { ...total, ...(Object.keys(resources).length > 0 ? { resources } : {}) };
}

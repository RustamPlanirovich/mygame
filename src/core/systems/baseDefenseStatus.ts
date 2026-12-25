/**
 * СОСТОЯНИЕ ОБОРОНЫ БАЗЫ (bigplan 39).
 *
 * Одно место, которое отвечает на вопрос «что сейчас происходит с обороной» — и карта
 * (FactoryGrid), и плашка тревоги (BaseAttackOverlay), и любой будущий индикатор берут ответ
 * отсюда. Раньше такого ответа не было вообще: атака выражалась только в просевшей полосе HP
 * внутри раздела «Оборона», а турели и щиты на сетке ничем не отличались от прочих зданий.
 *
 * Функция чистая: на вход — срез боевого состояния и каталог зданий, на выход — числа и
 * перечисление. Это позволяет проверить тестами именно правила («нет турелей и нет щитов =
 * база беззащитна»), а не то, как они нарисованы.
 *
 * ВАЖНО: базу защищают ровно `turret_mk1` и `shield_mk1` — именно их считает боевой блок тика.
 * `defense_turret_*` и `shield_generator_*` из каталога относятся к орбитальным платформам и
 * в обороне базы не участвуют, поэтому и здесь не учитываются: иначе плашка обещала бы защиту,
 * которой в симуляции нет.
 *
 * СЧИТАТЬ НАДО ПО СЕТКЕ, А НЕ ПО КАТАЛОГУ (bigplan.md, пункт 46). `state.buildings[].count` —
 * глобальный счётчик:
 * постройка на ОРБИТАЛЬНОЙ ПЛАТФОРМЕ увеличивает его точно так же, как постройка на базе.
 * Пока бой читал этот счётчик, турель, стоящая в другой галактике, стреляла по волне у
 * главной базы и жгла её энергию. Правильный источник — клетки базовой сетки, и берут его
 * все: и тик, и плашка, и подсветка (см. `countBaseDefense`).
 */

import type Decimal from 'break_eternity.js';
import type { TileJobs } from './construction';
import { jobEndsAt } from './jobs';
import { isCleanWave, type WaveRun } from './waveThreat';

export const BASE_TURRET_ID = 'turret_mk1';
export const BASE_SHIELD_ID = 'shield_mk1';

export type BaseDefenseLevel =
  /** База уничтожена — обороняться уже нечем. */
  | 'offline'
  /** Волны нет: тишина. */
  | 'calm'
  /** Идёт волна, но нет ни турелей, ни щитов, ни кораблей. */
  | 'undefended'
  /** Оборона есть, но не справляется: корпус уже задет, турели без энергии, щит пробит или у базы одни корабли. */
  | 'strained'
  /** Оборона на месте и работает. */
  | 'defended';

export interface BaseDefenseStatus {
  /** Идёт волна или на карте есть враги. */
  alarm: boolean;
  level: BaseDefenseLevel;
  turretCount: number;
  shieldCount: number;
  /** Врагов на карте прямо сейчас (между спавнами их может не быть даже во время волны). */
  enemies: number;
  /** Турели реально ведут огонь (есть цели и хватило энергии). */
  firing: boolean;
  /** Турели есть, цели есть, а энергии на залп не хватило. */
  turretsStarved: boolean;
  /** Щитовые модули построены, но заряд щита на нуле. */
  shieldDown: boolean;
  /** Заряд щита, 0..1. */
  shieldRatio: number;
  /** HP базы, 0..1. */
  baseRatio: number;
  /** По базе идёт урон прямо сейчас. */
  takingDamage: boolean;
  /** Секунд до конца волны (0, если волны нет). */
  secondsLeft: number;
}

/** Только то, что нужно этой функции: полный CombatState тянуть незачем. */
export interface BaseDefenseCombatInput {
  baseHp: Decimal;
  baseMaxHp: Decimal;
  shieldHp: Decimal;
  shieldMaxHp: Decimal;
  enemies: unknown[];
  waveEndsAt: number;
  defenseFireRatio: Decimal;
  baseDamageTakenPerSecond: Decimal;
  /** Нет — у боя витрины: там волну рисуют, а не считают. */
  wave?: WaveRun | null;
}

/** Только то, что нужно этой функции от каталога зданий. */
export interface BaseDefenseBuildingInput {
  id: string;
  count: number;
}

/**
 * Сколько турелей и щитов реально стоит НА СЕТКЕ БАЗЫ и участвует в бою.
 *
 * Строящееся и выключенное не считается: на карте такие клетки не подсвечиваются как
 * работающая оборона, и симуляция обязана говорить то же самое. Тик передаёт сюда уже
 * готовый `tileDisabled` (в нём и работы, и руины), UI — сырые `tileDisabled` + `tileJobs`.
 */
export function countBaseDefense(
  tiles: Record<string, string>,
  tileDisabled?: Record<string, boolean>,
  tileJobs?: Record<string, unknown>,
): BaseDefenseBuildingInput[] {
  let turrets = 0;
  let shields = 0;

  for (const key in tiles) {
    const id = tiles[key];
    if (id !== BASE_TURRET_ID && id !== BASE_SHIELD_ID) continue;
    if (tileDisabled?.[key]) continue;
    if (tileJobs?.[key]) continue;
    if (id === BASE_TURRET_ID) turrets++;
    else shields++;
  }

  return [
    { id: BASE_TURRET_ID, count: turrets },
    { id: BASE_SHIELD_ID, count: shields },
  ];
}

/**
 * Работы, которые к моменту `at` ещё не кончатся. Прогноз волны считал только стоящее: поставил три турели на
 * шестнадцать секунд, до волны тридцать — а «Бой» писал «Не выдержит», и рука тянулась ставить ещё (bigplan 77).
 */
export function jobsPast(jobs: TileJobs | undefined, at: number): TileJobs | undefined {
  if (!jobs || !Object.values(jobs).some((job) => jobEndsAt(job) <= at)) return jobs;
  return Object.fromEntries(Object.entries(jobs).filter(([, job]) => jobEndsAt(job) > at));
}

export interface DefenseWorks {
  turrets: number;
  shields: number;
  /** Когда встанет последнее из них. */
  readyAt: number;
  /** Сколько встанет до волны: их прогноз уже считает. */
  inTime: number;
}

/** Турели и щиты, которые строятся или улучшаются: в бою их пока нет. `null` — таких нет. */
export function defenseWorks(
  { tiles, tileDisabled, tileJobs }: { tiles: Record<string, string>; tileDisabled?: Record<string, boolean>; tileJobs?: TileJobs },
  nextWaveAt: number,
): DefenseWorks | null {
  const works: DefenseWorks = { turrets: 0, shields: 0, readyAt: 0, inTime: 0 };
  for (const [key, job] of Object.entries(tileJobs ?? {})) {
    const id = tiles[key];
    if ((id !== BASE_TURRET_ID && id !== BASE_SHIELD_ID) || tileDisabled?.[key]) continue;
    if (id === BASE_TURRET_ID) works.turrets++;
    else works.shields++;
    works.readyAt = Math.max(works.readyAt, jobEndsAt(job));
    if (jobEndsAt(job) <= nextWaveAt) works.inTime++;
  }
  return works.turrets + works.shields > 0 ? works : null;
}

const ratio = (part: Decimal, whole: Decimal): number => {
  if (whole.lte(0)) return 0;
  const v = Number(part.div(whole).toString());
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
};

export function computeBaseDefenseStatus(
  combat: BaseDefenseCombatInput,
  buildings: readonly BaseDefenseBuildingInput[],
  now: number,
  /** Мирные карты (модификатор `peaceful`) волн не получают — тревоги там не бывает. */
  isPeacefulMap = false,
  /** Корабли на посту у базы: с ними база не беззащитна и без турелей (аудит 12.2026, п. 147). */
  guards = 0,
): BaseDefenseStatus {
  const turretCount = buildings.find((b) => b.id === BASE_TURRET_ID)?.count ?? 0;
  const shieldCount = buildings.find((b) => b.id === BASE_SHIELD_ID)?.count ?? 0;

  const enemies = combat.enemies.length;
  const waveActive = combat.waveEndsAt > now;
  const baseAlive = combat.baseHp.gt(0);

  // Тревога держится всю волну, а не только пока на карте есть враги: между спавнами карта
  // пустеет на секунды, и мигающая от этого плашка читалась бы как «всё кончилось».
  const alarm = baseAlive && !isPeacefulMap && (enemies > 0 || waveActive);

  const fireRatio = Math.max(0, Math.min(1, Number(combat.defenseFireRatio.toString())));
  const firing = alarm && turretCount > 0 && enemies > 0 && fireRatio > 0;
  const turretsStarved = alarm && turretCount > 0 && enemies > 0 && fireRatio <= 0;

  const shieldRatio = ratio(combat.shieldHp, combat.shieldMaxHp);
  const shieldDown = alarm && shieldCount > 0 && shieldRatio <= 0;
  // Растущая волна пробивает и исправную оборону: «держит» при падающем корпусе — неправда (bigplan 72).
  const breached = alarm && !!combat.wave && combat.baseMaxHp.gt(0) && !isCleanWave(combat.wave.hullLost / combat.baseMaxHp.toNumber());

  let level: BaseDefenseLevel;
  if (!baseAlive) level = 'offline';
  else if (!alarm) level = 'calm';
  else if (turretCount === 0 && shieldCount === 0 && guards === 0) level = 'undefended';
  // Одни корабли — оборона неполная: часть волны они не берут никогда, и встретить её нечем.
  else if (breached || turretsStarved || shieldDown || (turretCount === 0 && shieldCount === 0)) level = 'strained';
  else level = 'defended';

  return {
    alarm,
    level,
    turretCount,
    shieldCount,
    enemies,
    firing,
    turretsStarved,
    shieldDown,
    shieldRatio,
    baseRatio: ratio(combat.baseHp, combat.baseMaxHp),
    takingDamage: combat.baseDamageTakenPerSecond.gt(0),
    secondsLeft: waveActive && !isPeacefulMap ? Math.ceil((combat.waveEndsAt - now) / 1000) : 0,
  };
}

/**
 * ВЫДЕРЖИТ ЛИ ПЛАТФОРМА СЛЕДУЮЩИЕ ВОЛНЫ (bigplan 77).
 *
 * «Под защитой» писали каждой платформе с запитанной турелью, а сильная волна второй галактики сносит платформу с одной
 * турелью целиком: приговор и бой расходились. Здесь бой идёт наперёд — теми же функциями, что в шаге игры
 * (platformFight.ts), только от одной смерти врага до другой, а не по десятой доле секунды.
 *
 * ПРОТИВ КОГО. Против самой тяжёлой волны, какую галактика может прислать, и так — раз за разом: корпус и броня между
 * волнами не чинятся. Волна из одних боссов редка, но сносит за раз, поэтому пережить ближайшую такую платформа
 * обязана, а копить на десять подряд — нет: после первой приговор пересчитается.
 *
 * ЧЕГО НЕ ЗНАЕТ. Резерв флота может быть занят у базы, поэтому без него считаем первым делом, а с ним — отдельно.
 */
import type Decimal from 'break_eternity.js';
import type { PlatformEnemy, Ship } from '../gameTypes';
import { GALAXIES } from '../constants/galaxies';
import { getTuningVersion } from '../tuning/tuning';
import { coverage } from './energyBalance';
import { FleetSession, fleetRoster } from './fleetBattle';
import { computePlatformThreat, type PlatformDefenseLoadout, type PlatformHull } from './platformDefense';
import { gatherPlatformForce, restPlatformShield, stepPlatformFight } from './platformFight';
import { platformEnemyCap, strongestPlatformWaves } from './platformWaves';

/** Энергия платформы: запас, его предел и ставки в секунду — в тишине и в бою. */
export interface PlatformBattleEnergy {
  stock: number;
  cap: number;
  production: number;
  calm: number;
  battle: number;
}

export interface PlatformFacts {
  id: string;
  galaxyId: string;
  hull: PlatformHull;
  shieldMaxHp: Decimal;
  /** Корпус, броня и щит полностью целой платформы. */
  toughness: number;
  /** Оборона с добавкой из `extra` «Защитных Турелей»: сколько их не хватает, считает та же сводка. */
  defenseWith: (extra: number) => PlatformDefenseLoadout;
  energy: PlatformBattleEnergy;
  ships: Ship[];
  autoDefend: boolean;
  autoRetreat: boolean;
  fleetDamage: number;
  /** Секунд между волнами — уже с политикой «реже нападают». */
  waveInterval: number;
  /** Секунд до ближайшей волны; 0 — уже идёт. */
  untilWave: number;
}

export interface PlatformForecast {
  /** Сколько самых сильных волн подряд выдержит; `Infinity` — любые. */
  waves: number;
  /** Переживёт ли ближайшую волну из одних боссов. */
  bosses: boolean;
  /** Доля огня турелей в бою: меньше единицы — энергии не хватит. */
  fire: number;
  /** Сколько «Защитных Турелей» добавить, чтобы держать всегда. 0 — хватит уже стоящих, но им нужна энергия; null — турелями не обойтись. */
  turretsNeeded: number | null;
  /** Без резерва не удержится, а с ним — да. */
  reserve: boolean;
}

/** Дальше тридцати самых сильных волн подряд (час при нынешнем сроке) не загадываем: столько подряд не бывает. */
export const FORECAST_WAVES = 30;
/** Добить врага посреди шага нельзя: шаг игры в бою не длиннее этого. */
const STEP_SECONDS = 0.2;
/** Корабли теряют прочность и уходят в док: их бой считаем мельче. */
const FLEET_STEP_SECONDS = 1;
/** Дальше советовать одни турели нечестно: им нужны десятки станций, а щиты и бронепластины сделают то же дешевле. */
const MAX_EXTRA_TURRETS = 20;
/** Бой без конца не считаем: враг без урона может стоять у платформы вечно. */
const LONGEST_FIGHT_SECONDS = 3600;

const clamp = (value: number, cap: number) => Math.max(0, Math.min(cap, value));

interface Front {
  hull: PlatformHull;
  stock: number;
  ships: Ship[];
  enemies: PlatformEnemy[];
  /** Наименьшая доля огня за бой. */
  fire: number;
}

/** Бой до последнего врага, гибели платформы или срока. Возвращает, сколько он шёл. */
function fight(facts: PlatformFacts, defense: PlatformDefenseLoadout, front: Front, limit: number, autoDefend: boolean): number {
  const { energy } = facts;
  let time = 0;
  while (front.enemies.length > 0 && time < limit && front.hull.hp.gt(0)) {
    const fleet = new FleetSession({ ships: front.ships, autoDefend, autoRetreat: facts.autoRetreat }, facts.fleetDamage);
    const short = energy.battle - energy.production;
    // Запас кончается посреди боя: с этого места турели стреляют слабее, и шаг обязан кончиться здесь же.
    let dt = short > 0 && front.stock > 0 ? Math.max(STEP_SECONDS, front.stock / short) : limit - time;
    if (front.ships.length > 0) dt = Math.min(dt, FLEET_STEP_SECONDS);
    dt = Math.min(dt, limit - time);

    const share = (seconds: number) => coverage(front.stock + energy.production * seconds, energy.battle * seconds);
    const gather = (efficiency: number) =>
      gatherPlatformForce({ id: facts.id, enemies: front.enemies, defense, energyEfficiency: efficiency, toughness: facts.toughness, fleet });
    let ratio = share(dt);
    let force = gather(ratio);
    const weakest = front.enemies.reduce((least, e) => Math.min(least, e.hp.toNumber()), Infinity);
    const { secondsToDestruction } = computePlatformThreat({
      ...front.hull,
      maxHp: front.hull.hp,
      enemies: front.enemies,
      defenseDps: force.dps,
      damageTakenMultiplier: defense.damageTakenMultiplier * (1 - force.fireShare),
      now: 0,
    });
    // Ближайшее событие: падёт враг или сама платформа.
    const event = Math.min(
      force.dps.gt(0) ? (weakest * front.enemies.length) / force.dps.toNumber() : Infinity,
      secondsToDestruction ?? Infinity,
    );
    const whole = Math.max(STEP_SECONDS, Math.ceil(event / STEP_SECONDS - 1e-9) * STEP_SECONDS);
    if (whole < dt) {
      dt = whole;
      ratio = share(dt);
      force = gather(ratio);
    }

    const step = stepPlatformFight({ id: facts.id, hull: front.hull, enemies: front.enemies, defense, force, fleet, dt });
    front.hull = step.hull;
    front.enemies = step.alive;
    front.ships = fleet.ships;
    front.fire = Math.min(front.fire, ratio);
    front.stock = clamp(front.stock + (energy.production - energy.battle * ratio) * dt, energy.cap);
    time += dt;
  }
  return time;
}

/** Тишина после волны: щит, накопитель и корабли восстанавливаются, корпус и броня — нет. */
function rest(facts: PlatformFacts, defense: PlatformDefenseLoadout, front: Front, seconds: number): void {
  if (front.enemies.length > 0 || !(seconds > 0)) return;
  front.hull = { ...front.hull, shieldHp: restPlatformShield(front.hull.shieldHp, defense.shieldRegenPerSecond, facts.shieldMaxHp, seconds) };
  front.stock = clamp(front.stock + (facts.energy.production - facts.energy.calm) * seconds, facts.energy.cap);
  if (front.ships.length > 0) {
    const fleet = new FleetSession({ ships: front.ships, autoDefend: facts.autoDefend, autoRetreat: facts.autoRetreat }, facts.fleetDamage);
    // Чужие посты на месте: снимаем только вызванных сюда из резерва.
    fleet.standDown([[...fleetRoster(front.ships).homes].map((id) => ({ id }))]);
    fleet.repair(seconds);
    front.ships = fleet.ships;
  }
}

const fleetHealth = (ships: readonly Ship[]): number => ships.reduce((sum, s) => sum + (s.status === 'repairing' ? 0 : s.hp.toNumber()), 0);

/** Сколько раз подряд платформа отобьёт такую волну; `Infinity` — после волны она не слабее, чем до неё. */
function holdWaves(facts: PlatformFacts, defense: PlatformDefenseLoadout, wave: readonly PlatformEnemy[], limit: number, autoDefend: boolean) {
  const front: Front = { hull: facts.hull, stock: facts.energy.stock, ships: facts.ships, enemies: [], fire: 1 };
  rest(facts, defense, front, facts.untilWave);
  const interval = limit === 1 ? LONGEST_FIGHT_SECONDS : facts.waveInterval;
  for (let n = 0; n < limit; n++) {
    const { hull, stock, ships } = front;
    front.enemies = [...front.enemies, ...wave.slice(0, Math.max(0, platformEnemyCap() - front.enemies.length))];
    const time = fight(facts, defense, front, interval, autoDefend);
    if (front.hull.hp.lte(0)) return { waves: n, fire: front.fire };
    if (limit === 1) return { waves: 1, fire: front.fire };
    rest(facts, defense, front, interval - time);
    const recovered =
      front.enemies.length === 0 &&
      front.hull.hp.gte(hull.hp) &&
      front.hull.armor.gte(hull.armor) &&
      front.hull.shieldHp.add(1e-6).gte(hull.shieldHp) &&
      front.stock + 1e-6 >= stock &&
      fleetHealth(front.ships) + 1e-6 >= fleetHealth(ships);
    if (recovered) return { waves: Infinity, fire: front.fire };
  }
  return { waves: limit, fire: front.fire };
}

type Waves = ReturnType<typeof strongestPlatformWaves>;

function outlook(facts: PlatformFacts, waves: Waves, extra: number, autoDefend = false): Pick<PlatformForecast, 'waves' | 'bosses' | 'fire'> {
  const defense = facts.defenseWith(extra);
  let held = Infinity;
  let fire = 1;
  for (const wave of waves.usual) {
    const result = holdWaves(facts, defense, wave, FORECAST_WAVES, autoDefend);
    held = Math.min(held, result.waves);
    fire = Math.min(fire, result.fire);
  }
  const bosses = waves.bosses.every((wave) => holdWaves(facts, defense, wave, 1, autoDefend).waves > 0);
  return { waves: held, bosses, fire };
}

/** Держит всё, что может прилететь. */
export const holdsEverything = ({ waves, bosses }: Pick<PlatformForecast, 'waves' | 'bosses'>): boolean => bosses && waves >= FORECAST_WAVES;

/** Сколько турелей добавить, если энергии у них вдоволь. Больше турелей — никогда не хуже, поэтому ищем делением пополам. */
function turretsNeeded(facts: PlatformFacts, waves: Waves): number | null {
  const lit: PlatformFacts = { ...facts, energy: { stock: 0, cap: 0, production: 1, calm: 0, battle: 1 } };
  const enough = (extra: number) => holdsEverything(outlook(lit, waves, extra));
  if (enough(0)) return 0;
  if (!enough(MAX_EXTRA_TURRETS)) return null;
  let low = 0;
  let high = MAX_EXTRA_TURRETS;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (enough(middle)) high = middle;
    else low = middle;
  }
  return high;
}

/*
 * Прогон — десятки боёв, а карточки перерисовываются каждый шаг. Щит и накопитель к началу волны от хода времени не
 * зависят, поэтому, пока на платформе ничего не меняется, ключ один и тот же.
 */
const known = new Map<string, { key: string; forecast: PlatformForecast }>();
const KNOWN_LIMIT = 50;

function keyOf(facts: PlatformFacts): string {
  const { energy, hull, ships } = facts;
  const defense = facts.defenseWith(0);
  const front: Front = { hull, stock: energy.stock, ships: [], enemies: [], fire: 1 };
  rest(facts, defense, front, facts.untilWave);
  const near = (value: number) => Number(value.toPrecision(3));
  return JSON.stringify([
    getTuningVersion(), facts.galaxyId, facts.waveInterval, facts.fleetDamage, facts.autoDefend, facts.autoRetreat, facts.toughness,
    near(hull.hp.toNumber()), near(hull.armor.toNumber()), near(front.hull.shieldHp.toNumber()), near(front.stock),
    energy.cap, near(energy.production), near(energy.calm), near(energy.battle),
    defense.turretDps.toNumber(), defense.damageTakenMultiplier, defense.shieldRegenPerSecond.toNumber(), facts.shieldMaxHp.toNumber(),
    ships.map((s) => [s.assignedTo === facts.id ? 1 : s.assignedTo ? 2 : 0, s.status === 'repairing', s.level, s.dps.toNumber(), s.hp.div(s.maxHp).mul(10).round().toNumber()]),
  ]);
}

export function forecastPlatform(facts: PlatformFacts): PlatformForecast {
  const key = keyOf(facts);
  const last = known.get(facts.id);
  if (last?.key === key) return last.forecast;

  const waves = strongestPlatformWaves(GALAXIES[facts.galaxyId as keyof typeof GALAXIES]);
  const alone = outlook(facts, waves, 0);
  const held = holdsEverything(alone);
  const reserve = !held && facts.autoDefend && fleetRoster(facts.ships).reserve.length > 0 && holdsEverything(outlook(facts, waves, 0, true));
  const forecast: PlatformForecast = { ...alone, reserve, turretsNeeded: held ? 0 : turretsNeeded(facts, waves) };
  if (known.size >= KNOWN_LIMIT) known.clear();
  known.set(facts.id, { key, forecast });
  return forecast;
}

/** Чем кончится бой, который уже идёт: через сколько секунд и уцелеет ли платформа. */
export function fightOutcome(facts: PlatformFacts, enemies: readonly PlatformEnemy[]): { survives: boolean; seconds: number } {
  const front: Front = { hull: facts.hull, stock: facts.energy.stock, ships: facts.ships, enemies: [...enemies], fire: 1 };
  const seconds = fight(facts, facts.defenseWith(0), front, LONGEST_FIGHT_SECONDS, facts.autoDefend);
  return { survives: front.hull.hp.gt(0), seconds };
}

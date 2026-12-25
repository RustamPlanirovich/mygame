/**
 * КАРАВАН В ПУТИ: ЗАСАДЫ, ПРОЧНОСТЬ, ВМЕСТИМОСТЬ (аудит 12.2026, п. 148).
 *
 * ЧТО БЫЛО. Пират на караван создавался уровня 5–14 с уроном от 114 в секунду, а прочность каравана
 * равнялась 10 + 5 за уровень «Защиты»: первая же засада уничтожала любой караван за секунду, и
 * исход решал один жребий — напали или нет. Сороковой уровень «Защиты» не менял ничего. «Вместимость»
 * не читал никто: одним рейсом уезжали пятьдесят миллионов руды.
 *
 * ПРАВИЛО. Засада стреляет, пока караван не оторвётся (в среднем CARAVAN_ESCAPE_SECONDS) или пока её
 * не добьёт охрана; урон снимает прочность, и она не восстанавливается до конца рейса. Прочность
 * растёт с «Защитой», поэтому защищённый караван переживает две-три засады, а голый — не каждую.
 * Все шансы заданы через exp(−λ·dt): исход не зависит от того, как часто шагает логистика.
 */

import type Decimal from 'break_eternity.js';
import type { Caravan, CaravanUpgrades, Galaxy, GalaxyDangerLevel, GalaxyId, PlatformEnemy } from '../gameTypes';
import { GALAXIES } from '../constants/galaxies';
import { D } from '../math/format';
import { balanceNumber, tuneFields } from '../tuning/balance';

const GROUP = 'Караваны';

const CARAVAN_HULL = balanceNumber({
  key: 'caravan.hull',
  group: GROUP,
  section: 'Прочность',
  label: 'Прочность каравана без улучшений',
  unit: 'ед.',
  default: 300,
  min: 1,
  max: 1e12,
  step: 10,
});
const CARAVAN_HULL_PER_LEVEL = balanceNumber({
  key: 'caravan.hull_per_level',
  group: GROUP,
  section: 'Прочность',
  label: 'Прибавка прочности за уровень «Защиты»',
  hint: 'Доля от прочности без улучшений: 0.5 — +50 % за уровень',
  default: 0.5,
  min: 0,
  max: 100,
  step: 0.05,
});
const CARAVAN_ESCAPE_SECONDS = balanceNumber({
  key: 'caravan.escape_seconds',
  group: GROUP,
  section: 'Засады',
  label: 'Сколько в среднем караван отрывается от засады',
  unit: 'с',
  default: 20,
  min: 0.5,
  max: 3600,
  step: 1,
});
const CARAVAN_CAPACITY = balanceNumber({
  key: 'caravan.capacity',
  group: GROUP,
  section: 'Вместимость',
  label: 'Вместимость каравана без улучшений',
  hint: 'Единиц груза всех видов вместе',
  unit: 'ед.',
  default: 20_000,
  min: 1,
  max: 1e15,
  step: 1000,
});
const CARAVAN_CAPACITY_GROWTH = balanceNumber({
  key: 'caravan.capacity_growth',
  group: GROUP,
  section: 'Вместимость',
  label: 'Рост вместимости за уровень «Вместимости»',
  hint: '1.2 — каждый уровень умножает вместимость в 1.2 раза',
  default: 1.2,
  min: 1,
  max: 10,
  step: 0.05,
});

interface AmbushProfile {
  /** Засад в минуту пути. */
  perMinute: number;
  dps: number;
  hp: number;
}

/** Засады по опасности галактики. Урон растёт медленнее риска: иначе «Защиту» пришлось бы качать без конца. */
export const AMBUSH_BY_DANGER: Record<GalaxyDangerLevel, AmbushProfile> = {
  very_low: { perMinute: 0.15, dps: 12, hp: 150 },
  low: { perMinute: 0.4, dps: 22, hp: 250 },
  medium: { perMinute: 0.6, dps: 24, hp: 400 },
  high: { perMinute: 0.75, dps: 32, hp: 800 },
  very_high: { perMinute: 0.95, dps: 36, hp: 1300 },
  extreme: { perMinute: 1.1, dps: 38, hp: 1800 },
};

const DANGER_LABEL: Record<GalaxyDangerLevel, string> = {
  very_low: 'Засады: очень низкая опасность',
  low: 'Засады: низкая опасность',
  medium: 'Засады: средняя опасность',
  high: 'Засады: высокая опасность',
  very_high: 'Засады: очень высокая опасность',
  extreme: 'Засады: предельная опасность',
};
for (const danger of Object.keys(AMBUSH_BY_DANGER) as GalaxyDangerLevel[]) {
  tuneFields(AMBUSH_BY_DANGER[danger], {
    prefix: `caravan.ambush.${danger}`,
    group: GROUP,
    section: DANGER_LABEL[danger],
    fields: {
      perMinute: {
        label: 'Засад в минуту пути',
        hint: 'В рейсе между галактиками берётся среднее по обеим',
        min: 0,
        max: 60,
        step: 0.05,
      },
      dps: { label: 'Урон засады в секунду', min: 0, max: 1e12, step: 1 },
      hp: { label: 'Прочность засады', hint: 'Её снимают только корабли охраны', unit: 'ед.', min: 1, max: 1e12, step: 10 },
    },
  });
}

/** Прочность каравана с таким уровнем «Защиты». */
export const caravanHull = (defenseLevel: number): number =>
  CARAVAN_HULL.get() * (1 + CARAVAN_HULL_PER_LEVEL.get() * Math.max(0, defenseLevel));

/** Сколько единиц груза увезёт один караван. */
export const caravanCapacity = (capacityLevel: number): Decimal =>
  D(CARAVAN_CAPACITY.get()).mul(CARAVAN_CAPACITY_GROWTH.get() ** Math.max(0, capacityLevel)).floor();

/** Груз больше вместимости? С допуском на сложение дробей: ровно полный караван — не перегруз. */
export const overCapacity = (cargo: Decimal, capacityLevel: number): boolean =>
  cargo.gt(caravanCapacity(capacityLevel).mul(1 + 1e-9));

const UPGRADE_BASE_COST: Record<keyof CaravanUpgrades, number> = { speed: 1000, capacity: 800, defense: 1200 };

/** Цена следующего уровня: её показывает раздел и её же списывает стор. */
export const caravanUpgradeCost = (type: keyof CaravanUpgrades, level: number): number => UPGRADE_BASE_COST[type] * 1.5 ** level;

/** Сколько секунд идёт рейс: время в пути и шанс дойти панель и отправка берут отсюда. */
export function caravanSeconds(from: GalaxyId, to: GalaxyId, speedLevel: number, viaGate = false): number {
  const seconds = (from === to ? 30 : 180) / (1 + Math.max(0, speedLevel) * 0.2);
  // Врата между Измерениями: рейс между галактиками — секунда. Не ноль: на длительность делят.
  return viaGate && from !== to ? Math.min(1, seconds) : seconds;
}

const dangerOf = (id: GalaxyId): GalaxyDangerLevel => (GALAXIES[id] as Galaxy | undefined)?.dangerLevel ?? 'low';

/** Засад в минуту на маршруте — среднее по обоим концам. */
export const routeRisk = (from: GalaxyId, to: GalaxyId): number =>
  (AMBUSH_BY_DANGER[dangerOf(from)].perMinute + AMBUSH_BY_DANGER[dangerOf(to)].perMinute) / 2;

/** Кто нападает на маршруте: пираты опасного конца. */
export function routeAmbush(from: GalaxyId, to: GalaxyId): AmbushProfile {
  const a = AMBUSH_BY_DANGER[dangerOf(from)];
  const b = AMBUSH_BY_DANGER[dangerOf(to)];
  return a.dps >= b.dps ? a : b;
}

/** Маршрут каравана словами — для сообщений и списков. */
export function caravanRoute(
  caravan: Pick<Caravan, 'fromId' | 'toId'>,
  platforms: ReadonlyArray<{ id: string; name: string }>,
): string {
  const place = (id: string) =>
    id === 'main_base' ? 'База' : `«${platforms.find((p) => p.id === id)?.name ?? 'платформы нет'}»`;
  return `${place(caravan.fromId)} → ${place(caravan.toId)}`;
}

/** Уровень засады для опыта охраны — чем опаснее маршрут, тем ценнее победа. */
const AMBUSH_LEVEL: Record<GalaxyDangerLevel, number> = {
  very_low: 2,
  low: 5,
  medium: 7,
  high: 11,
  very_high: 16,
  extreme: 20,
};

const createAmbush = (caravan: Caravan, now: number): PlatformEnemy => {
  const { dps, hp } = routeAmbush(caravan.fromGalaxyId, caravan.toGalaxyId);
  const level = Math.max(AMBUSH_LEVEL[dangerOf(caravan.fromGalaxyId)], AMBUSH_LEVEL[dangerOf(caravan.toGalaxyId)]);
  return {
    id: `ambush_${caravan.id}_${now}`,
    type: 'pirate_raider',
    level,
    name: 'Пиратская засада',
    maxHp: D(hp),
    hp: D(hp),
    dps: D(dps),
    armor: D(0),
    damageType: 'mixed',
    shieldPierce: 0,
    armorPierce: 0,
    isBoss: false,
    distance: 0,
    speed: 0,
  };
};

/** Шанс события за `dt` секунд при частоте `perSecond`. */
const chance = (perSecond: number, dt: number): number => 1 - Math.exp(-Math.max(0, perSecond) * dt);

export interface CaravanStepInput {
  dt: number;
  now: number;
  /** Уровень «Защиты» — для караванов, отправленных до этой правки: своей прочности у них нет. */
  defenseLevel: number;
  /** Урон охраны в секунду. */
  escortDps: number;
  /** Доля огня, которую принимает охрана. */
  escortShare: number;
  random?: () => number;
}

export type CaravanEvent = 'ambush' | 'escaped' | 'repelled' | 'destroyed' | null;

export interface CaravanStep {
  caravan: Caravan;
  event: CaravanEvent;
  /** Урон, доставшийся охране, и сила удара — для брони кораблей. */
  escortDamage: number;
  enemyPower: number;
  /** Сумма уровней добитых врагов: опыт охраны. */
  killedLevels: number;
  kills: number;
}

/** Один шаг боевой части рейса. Прибытие и разгрузка — забота вызывающего. */
export function stepCaravanBattle(input: Caravan, opts: CaravanStepInput): CaravanStep {
  const { dt, now, escortDps, escortShare } = opts;
  const random = opts.random ?? Math.random;
  const quiet = { escortDamage: 0, enemyPower: 0, killedLevels: 0, kills: 0 };

  let caravan = input;
  if (!caravan.maxDefense) {
    /*
     * Караван из старого сейва: его `defense` — 10–200 единиц прежней шкалы. Прочность ставится по
     * уровню «Защиты», а сидящего на нём рейдера с уроном в сотни сменяет обычная засада.
     */
    const hull = D(caravanHull(opts.defenseLevel));
    caravan = { ...caravan, defense: hull, maxDefense: hull };
    if (caravan.status === 'under_attack') caravan.underAttackBy = [createAmbush(caravan, now)];
  }

  if (caravan.status === 'traveling') {
    if (random() >= chance(caravan.riskLevel / 60, dt)) return { caravan, event: null, ...quiet };
    return {
      caravan: { ...caravan, status: 'under_attack', underAttackBy: [createAmbush(caravan, now)] },
      event: 'ambush',
      ...quiet,
    };
  }
  if (caravan.status !== 'under_attack') return { caravan, event: null, ...quiet };

  const enemies = caravan.underAttackBy ?? [];
  let fire = 0;
  let power = 0;
  let left = escortDps * dt;
  let killedLevels = 0;
  let kills = 0;
  const alive: PlatformEnemy[] = [];
  for (const enemy of enemies) {
    const dps = enemy.dps.toNumber();
    const hp = enemy.hp.toNumber();
    power = Math.max(power, dps);
    if (left < hp) {
      fire += dps * dt;
      alive.push(left > 0 ? { ...enemy, hp: D(hp - left) } : enemy);
      left = 0;
      continue;
    }
    // Стрелял, пока жил: иначе при редком шаге охрана снимала бы врага без единого выстрела.
    fire += dps * (escortDps > 0 ? Math.min(dt, hp / escortDps) : dt);
    left -= hp;
    kills++;
    killedLevels += enemy.level;
  }

  const defense = caravan.defense.sub(fire * (1 - escortShare)).max(D(0));
  const result = { escortDamage: fire * escortShare, enemyPower: power, killedLevels, kills };
  if (defense.lte(0)) {
    return { caravan: { ...caravan, defense, status: 'destroyed', underAttackBy: alive }, event: 'destroyed', ...result };
  }
  if (alive.length === 0) {
    return { caravan: { ...caravan, defense, status: 'traveling', underAttackBy: undefined }, event: 'repelled', ...result };
  }
  if (random() < chance(1 / CARAVAN_ESCAPE_SECONDS.get(), dt)) {
    return { caravan: { ...caravan, defense, status: 'traveling', underAttackBy: undefined }, event: 'escaped', ...result };
  }
  return { caravan: { ...caravan, defense, underAttackBy: alive }, event: null, ...result };
}

/**
 * Шанс довести караван без охраны — тот же бой, просчитанный по секундам для всех исходов сразу.
 *
 * Панель показывает это число ДО отправки: «Защита» и «Скорость» видны результатом, а не процентом к
 * непонятной шкале. Считается распределение, а не проба: «в дороге» и «в засаде» с числом секунд,
 * которые караван уже провёл под огнём. Время в засаде — тоже время пути, поэтому готовая формула
 * «засад столько-то, каждая по столько-то» занижала бы шанс на десятую.
 */
export function caravanArrivalChance(route: {
  from: GalaxyId;
  to: GalaxyId;
  seconds: number;
  defenseLevel: number;
}): number {
  const { dps } = routeAmbush(route.from, route.to);
  const escape = CARAVAN_ESCAPE_SECONDS.get();
  const steps = Math.ceil(route.seconds);
  /** Столько секунд под огнём караван не переживёт. */
  const limit = Math.ceil(caravanHull(route.defenseLevel) / dps);
  // Прочности больше, чем засады могут отнять за весь рейс: считать нечего.
  if (!(dps > 0) || limit > steps + 20 * escape) return 1;

  const hit = chance(routeRisk(route.from, route.to) / 60, 1);
  const away = chance(1 / escape, 1);
  const road = new Float64Array(limit);
  const fight = new Float64Array(limit);
  road[0] = 1;
  for (let step = 0; step < steps; step++) {
    // С конца к началу: доля переходит только на секунду вперёд и дважды за шаг не считается.
    for (let k = Math.min(step, limit - 1); k >= 0; k--) {
      const travelling = road[k];
      const fighting = fight[k];
      road[k] = travelling * (1 - hit);
      fight[k] = travelling * hit;
      if (k + 1 < limit) {
        road[k + 1] += fighting * away;
        fight[k + 1] += fighting * (1 - away);
      }
    }
  }
  let total = 0;
  for (let k = 0; k < limit; k++) {
    // Прибыть с засадой на хвосте нельзя: ей ещё надо не добить караван.
    total += road[k] + fight[k] * (1 - (1 - away) ** (limit - 1 - k));
  }
  return Math.min(1, total);
}

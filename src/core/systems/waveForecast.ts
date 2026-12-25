/**
 * ВЫДЕРЖИТ ЛИ БАЗА СЛЕДУЮЩУЮ ВОЛНУ — прогоном самой волны (bigplan 72).
 *
 * Пока волны были одинаковы, хватало счёта турелей: «есть — значит, обороны хватает». Растущей волне
 * такой ответ врёт, поэтому раздел «Бой», шапка и ИКАР спрашивают здесь. Формулой не обойтись: враги
 * идут по одному, у щита свой запас, часть волны перехватывает флот, — и дешевле сыграть волну
 * обычными числами, чем объяснять, почему формула разошлась с боем. Порядок действий — тот же, что в
 * боевом блоке `tick`; сверяет их `gameStore.waves.test.ts`.
 *
 * Состав и скорости — средние, поэтому живая волна бывает чуть легче или тяжелее.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import { galaxyEffectsOf } from './galaxyBonuses';
import type { Enemy, GameState } from '../gameTypes';
import {
  computeAegisAutoRepairPerSecond,
  computeAegisShieldBoostMultiplier,
  computeAegisSmartTargetingEnabled,
  computeAegisTurretOverdriveMultiplier,
} from '../constants/aegis';
import {
  BASE_REGEN_PER_SECOND,
  ENEMY_IMPACT_DAMAGE,
  SPAWN_INTERVAL_SECONDS,
  WAVE_DURATION_SECONDS,
  isFirstRun,
  softWaveShare,
} from '../constants/combatParams';
import { getMapDefinition } from '../constants/maps';
import { computeNanoAttackDpsPerSecond, computeNanoRepairHpPerSecond } from '../constants/nanoSwarm';
import { computeCombatMultiplier } from '../constants/progression';
import { megastructureEffects } from '../constants/megastructures';
import { prestigeRunMultipliers } from '../constants/prestige';
import { aggregatePolicyEffects } from '../production/policyEffects';
import { calculateArtifactBonuses } from '../../utils/artifactHelpers';
import { BASE_SHIELD_ID, BASE_TURRET_ID, countBaseDefense, jobsPast } from './baseDefenseStatus';
import { energyNet } from './energyBalance';
import { BASE_POST, FleetSession, baseNeedDps, fleetWaveShare, isIntercepted } from './fleetBattle';
import { ENEMY_TRAITS, enemyDamageFactor, typicalEnemy } from './waveEnemies';
import { isCleanWave, threatChapter, waveDamageFactor, wavePower, type ThreatInput } from './waveThreat';

/** Оборона базы обычными числами, со всеми множителями. */
export interface WaveDefense {
  /** Урон турелей и нано-роя в секунду при полном накопителе. */
  dps: number;
  fleetDps: number;
  shieldHp: number;
  shieldMax: number;
  /** Восстановление щита, пока идёт волна, и от нано-роя. */
  shieldRegen: number;
  hull: number;
  hullMax: number;
  hullRepair: number;
  smartTargeting: boolean;
}

export interface WaveOutcome {
  /** Сколько врагов долетело до базы и сколько их было. */
  leaked: number;
  total: number;
  /** Сколько прочности потеряет корпус. */
  hullLost: number;
}

/** Урон турелей базы в секунду — одна формула на бой и на расчёт наперёд. */
export function baseTurretDps(
  dps: Decimal,
  count: number,
  mult: { combat: Decimal; proximity: number; overdrive: number; damage: number; defense: number },
): Decimal {
  // Политики дают турелям обе ручки: damage — как любому оружию, defense — как оборонительному сооружению.
  return dps.mul(mult.combat).mul(mult.proximity).mul(mult.overdrive).mul(count).mul(mult.damage).mul(mult.defense);
}

const STEP = 0.2;
/** Самый медленный враг долетает раньше; предел — на случай правок скорости в редакторе. */
const FLIGHT_LIMIT_SECONDS = 120;
const FIELD_LIMIT = 40;

interface Foe {
  type: Enemy['type'];
  hp: number;
  speed: number;
  distance: number;
  order: number;
}

/** Где волна сейчас: сколько секунд идёт, на какой выпустит следующего врага и кто уже в полёте. */
interface WaveProgress {
  time: number;
  nextSpawn: number;
  foes: Foe[];
}

/**
 * Сыграть одну волну. `share` — какая часть врагов придёт (первые волны первого забега), `from` — доиграть
 * идущую с того места, где она сейчас.
 */
export function playWave(defense: WaveDefense, power: number, share = 1, from?: WaveProgress): WaveOutcome {
  const duration = WAVE_DURATION_SECONDS.get();
  const interval = SPAWN_INTERVAL_SECONDS.get();
  const damage = waveDamageFactor(power);
  const impact = ENEMY_IMPACT_DAMAGE.dec().toNumber() * damage;
  const fleetShare = fleetWaveShare(defense.fleetDps);
  let { hull, shieldHp } = defense;
  let foes = from?.foes ?? [];
  let nextSpawn = from?.nextSpawn ?? 0;
  let total = 0;
  let leaked = 0;
  let hullLost = 0;

  const strike = (amount: number) => {
    const absorbed = Math.min(shieldHp, amount);
    shieldHp -= absorbed;
    hull -= amount - absorbed;
    hullLost += amount - absorbed;
  };
  const shoot = (budget: number) => {
    let left = budget;
    while (left > 0 && foes.length > 0) {
      let at = 0;
      if (defense.smartTargeting) for (let i = 1; i < foes.length; i++) if (foes[i].hp > foes[at].hp) at = i;
      const hp = foes[at].hp;
      if (hp > left) foes[at].hp = hp - left;
      else foes.splice(at, 1);
      left -= hp;
    }
  };

  for (let time = from?.time ?? 0; time < duration + FLIGHT_LIMIT_SECONDS; time += STEP) {
    const active = time < duration;
    if (!active && foes.length === 0) break;
    if (active) shieldHp = Math.min(defense.shieldMax, shieldHp + defense.shieldRegen * STEP);
    while (active && time >= nextSpawn && foes.length < FIELD_LIMIT) {
      const order = Math.round(nextSpawn / interval);
      const { type, hp, speed } = typicalEnemy(order);
      foes.push({ type, hp: hp * power, speed, distance: 1, order });
      total++;
      nextSpawn += interval / share;
    }
    foes = foes.filter((foe) => {
      foe.distance -= foe.speed * STEP;
      if (foe.distance > 0) return true;
      leaked++;
      strike(impact);
      return false;
    });
    let fleetBudget = defense.fleetDps * STEP;
    foes = foes.filter((foe) => {
      if (fleetBudget <= 0 || !isIntercepted(foe.order, fleetShare)) return true;
      const hp = foe.hp;
      foe.hp -= fleetBudget;
      fleetBudget -= hp;
      return foe.hp > 0;
    });
    shoot(defense.dps * STEP);
    for (const foe of foes) {
      const traits = ENEMY_TRAITS[foe.type];
      const near = enemyDamageFactor(foe.distance, traits.contactRange);
      if (near <= 0) continue;
      const raw = traits.dps.toNumber() * damage * near * STEP;
      const pierce = raw * traits.shieldPierce;
      hull -= pierce;
      hullLost += pierce;
      strike(raw - pierce);
    }
    // Ремонт в бою не уменьшает потерю: угроза считает пропущенные удары, а не остаток прочности.
    hull = Math.min(defense.hullMax, hull + defense.hullRepair * STEP);
    if (hull <= 0) return { leaked: leaked + foes.length, total, hullLost: defense.hullMax };
  }
  return { leaked, total, hullLost };
}

/** Сколько секунд обороне приходится работать: сама волна и долёт последних врагов. */
const FIGHT_TAIL_SECONDS = 9;

/** Какую часть боя турели и щиты проработают при нынешнем накопителе и приходе энергии. */
function energyShare(state: DefenseInput, turrets: number, shields: number, seconds: number): number {
  const building = (id: string) => state.buildings.find((b) => b.id === id);
  const perSecond =
    ((building(BASE_TURRET_ID)?.combat?.energyPerSecond.toNumber() ?? 0) * turrets +
      (building(BASE_SHIELD_ID)?.defense?.energyPerSecond.toNumber() ?? 0) * shields) *
    defenseEnergyMultiplier(state);
  if (!(perSecond > 0)) return 1;
  const income = Math.max(0, energyNet(state).toNumber());
  return Math.min(1, state.resources.energy.amount.toNumber() / (perSecond * seconds) + income / perSecond);
}

/** Турели и щиты, которые будут в строю к моменту `at`: стоящие и те, чья работа к нему кончится. */
function standingAt({ grid }: Pick<DefenseInput, 'grid'>, at: number): { turrets: number; shields: number } {
  const counts = countBaseDefense(grid.tiles, grid.tileDisabled, jobsPast(grid.tileJobs, at));
  const countOf = (id: string) => counts.find((c) => c.id === id)?.count ?? 0;
  return { turrets: countOf(BASE_TURRET_ID), shields: countOf(BASE_SHIELD_ID) };
}

/** Хватит ли обороне энергии на целую волну: 1 — хватит, 0.4 — турели и щиты проработают 40 % боя (bigplan 73). */
export function waveEnergyShare(state: DefenseInput): number {
  const { turrets, shields } = standingAt(state, state.combat.nextWaveAt);
  return energyShare(state, turrets, shields, WAVE_DURATION_SECONDS.get() + FIGHT_TAIL_SECONDS);
}

export type DefenseInput = Pick<
  GameState,
  | 'aegis' | 'artifacts' | 'buildings' | 'combat' | 'energyConsumption' | 'energyDemonRent' | 'energyOther'
  | 'energyProduction' | 'fleet' | 'grid' | 'megastructures' | 'nanoSwarm' | 'politics' | 'prestige' | 'proceduralGalaxies'
  | 'research' | 'resources'
>;

export type DefenseUnitInput = Pick<DefenseInput, 'aegis' | 'artifacts' | 'buildings' | 'megastructures' | 'politics' | 'prestige' | 'research'>;

/** Во сколько раз больше паспорта оборона базы берёт из накопителя. */
const defenseEnergyMultiplier = (state: Pick<DefenseInput, 'prestige' | 'megastructures'>): number =>
  prestigeRunMultipliers(state.prestige).energyConsumption * megastructureEffects(state.megastructures.built).energyConsumption;

/**
 * Одна турель и один щит базы со всеми множителями боя. Их берут и расчёт волны, и карточка здания: та показывала
 * паспорт, и турель с «Урон 3.00/с» на деле стреляла втрое сильнее (bigplan 77).
 */
export function baseDefenseUnit(state: DefenseUnitInput) {
  const turret = state.buildings.find((b) => b.id === BASE_TURRET_ID);
  const shield = state.buildings.find((b) => b.id === BASE_SHIELD_ID)?.defense;
  const levels = state.aegis.levels;
  const { specials } = aggregatePolicyEffects(state.politics.activePolicies);
  const combat = computeCombatMultiplier(state.research.levels).mul(
    calculateArtifactBonuses(state.artifacts.discovered, state.artifacts.equipped).combatPower,
  );
  return {
    combat,
    specials,
    energy: defenseEnergyMultiplier(state),
    turretDps: baseTurretDps(turret?.combat?.dps ?? D(0), 1, {
      combat,
      proximity: turret?.proximityMultiplier ?? 1,
      overdrive: computeAegisTurretOverdriveMultiplier(levels.turret_overdrive ?? 0),
      damage: specials.damage,
      defense: specials.defense,
    }),
    shieldMax: D(shield?.shieldMaxHp ?? 0).mul(specials.defense),
    shieldRegen: D(shield?.shieldRegenPerSecond ?? 0)
      .mul(combat)
      .mul(computeAegisShieldBoostMultiplier(levels.shield_boost ?? 0)),
  };
}

/**
 * Оборона, которая встретит волну: с резервом флота и с поправкой на накопитель. `seconds` — сколько ей ещё
 * работать: в середине боя энергии нужно меньше, чем на целую волну. `at` — к какому моменту: достроенное до него уже
 * в строю; без него — к следующей волне.
 */
export function waveDefenseOf(
  state: DefenseInput,
  seconds = WAVE_DURATION_SECONDS.get() + FIGHT_TAIL_SECONDS,
  at = state.combat.nextWaveAt,
): WaveDefense {
  const standing = standingAt(state, at);
  const turret = state.buildings.find((b) => b.id === BASE_TURRET_ID);
  const shield = state.buildings.find((b) => b.id === BASE_SHIELD_ID)?.defense;
  const turrets = turret?.combat ? standing.turrets : 0;
  const shields = shield ? standing.shields : 0;
  const levels = state.aegis.levels;
  const unit = baseDefenseUnit(state);
  const { combat, specials } = unit;
  const turretDps = turrets === 0 ? 0 : unit.turretDps.mul(turrets).toNumber();
  const { total, allocation } = state.nanoSwarm;
  const nanoDps = computeNanoAttackDpsPerSecond(total, allocation.attack ?? 0, combat).mul(specials.damage).toNumber();

  const fleet = new FleetSession(state.fleet, specials.damage * galaxyEffectsOf(state.proceduralGalaxies.galaxies).fleet);
  fleet.engage(BASE_POST, baseNeedDps);

  const fed = energyShare(state, turrets, shields, seconds);
  const shieldMax = shields === 0 ? 0 : unit.shieldMax.mul(shields).toNumber();
  const moduleRegen = shields === 0 ? 0 : unit.shieldRegen.mul(shields).toNumber();

  return {
    dps: turretDps * fed + nanoDps,
    fleetDps: fleet.dps(BASE_POST),
    shieldHp: Math.min(shieldMax, state.combat.shieldHp.toNumber()),
    shieldMax,
    shieldRegen: moduleRegen * fed + computeNanoRepairHpPerSecond(total, allocation.repair ?? 0, combat).toNumber(),
    hull: state.combat.baseHp.toNumber(),
    hullMax: state.combat.baseMaxHp.toNumber(),
    hullRepair: computeAegisAutoRepairPerSecond(levels.auto_repair ?? 0),
    smartTargeting: computeAegisSmartTargetingEnabled(levels),
  };
}

export type NextWaveInput = DefenseInput & ThreatInput & Pick<GameState, 'maps'>;

/** `holds` — отобьётся чисто, `leaks` — кто-то прорвётся, `breaks` — потеряет половину корпуса и больше. */
export type WaveVerdict = 'holds' | 'leaks' | 'breaks';

/**
 * Чем кончится волна — одинаково для той, что идёт, и для следующей (bigplan 77): правила были разные, и одна и та же
 * царапина до волны звалась «впритык» жёлтым, а в бою — «не держит» красным.
 */
export interface WaveOutlook {
  power: number;
  /** Какая часть врагов придёт: меньше единицы — учебная волна первого забега. */
  share: number;
  /** Есть чем встречать: турель, щит или корабли. */
  armed: boolean;
  /** Сколько прочности потеряет корпус — не больше, чем в нём есть. */
  hullLost: number;
  verdict: WaveVerdict;
}

export interface NextWave extends WaveOutlook {
  chapter: number;
  threat: number;
}

const verdictOf = (hullLost: number, hullMax: number): WaveVerdict => {
  const share = hullLost / Math.max(1, hullMax);
  return isCleanWave(share) ? 'holds' : share >= 0.5 ? 'breaks' : 'leaks';
};

const isPeaceful = (state: Pick<GameState, 'maps'>): boolean =>
  getMapDefinition(state.maps.currentMapId ?? '')?.modifiers.includes('peaceful') === true;

/** `hullLost` здесь — за всю волну: потерянное и то, что корпус ещё потеряет. */
export interface CurrentWave extends WaveOutlook {
  /** До конца выпуска врагов; ноль — летят последние. */
  secondsLeft: number;
}

/**
 * Чем кончится волна, которая идёт сейчас (bigplan 73): доигрываем её с нынешнего места — с этими врагами,
 * этим щитом и этим накопителем. `null` — волны нет.
 */
export function currentWave(state: NextWaveInput, now: number): CurrentWave | null {
  const { combat } = state;
  const left = Math.max(0, combat.waveEndsAt - now) / 1000;
  if ((left === 0 && combat.enemies.length === 0) || isPeaceful(state)) return null;

  const hullMax = combat.baseMaxHp.toNumber();
  const lost = combat.wave?.hullLost ?? 0;
  const time = Math.max(0, WAVE_DURATION_SECONDS.get() - left);
  const power = combat.wave?.power ?? 1;
  const share = softWaveShare(isFirstRun(state), state.stats.attacksDefended);
  const { turrets, shields } = standingAt(state, now);
  const defense = waveDefenseOf(state, left + FIGHT_TAIL_SECONDS, now);
  const rest = combat.baseHp.lte(0)
    ? hullMax
    : playWave(
        defense,
        power,
        share,
        {
          time,
          nextSpawn: time + Math.max(0, combat.nextSpawnAt - now) / 1000,
          foes: combat.enemies.map(({ type, hp, speed, distance, order }) => ({ type, hp: hp.toNumber(), speed, distance, order: order ?? 0 })),
        },
      ).hullLost;
  const hullLost = Math.min(hullMax, lost + rest);
  return {
    secondsLeft: Math.ceil(left),
    power,
    share,
    armed: defense.fleetDps > 0 || turrets + shields > 0,
    hullLost,
    verdict: verdictOf(hullLost, hullMax),
  };
}

/** Следующая волна и чем она кончится. `null` — на мирной карте волн нет. */
export function nextWave(state: NextWaveInput): NextWave | null {
  if (isPeaceful(state)) return null;
  const chapter = threatChapter(state);
  const { threat } = state.combat;
  const power = wavePower(chapter, threat);
  const share = softWaveShare(isFirstRun(state), state.stats.attacksDefended);
  const defense = waveDefenseOf(state);
  const { turrets, shields } = standingAt(state, state.combat.nextWaveAt);
  // Задетый корпус до волны ещё подлечится: без этого сразу после пробоины совет хоронил бы базу дважды.
  const waitSeconds = Math.max(0, state.combat.nextWaveAt - Date.now()) / 1000;
  const hull = Math.min(defense.hullMax, defense.hull + BASE_REGEN_PER_SECOND.dec().toNumber() * waitSeconds);
  // Ремонт прямо в бою даёт пропустить больше ударов, чем есть прочности: «потеряет 119» при корпусе 100 (bigplan 77).
  const hullLost = Math.min(defense.hullMax, playWave({ ...defense, hull }, power, share).hullLost);
  return {
    chapter,
    threat,
    power,
    share,
    armed: defense.fleetDps > 0 || turrets + shields > 0,
    hullLost,
    verdict: verdictOf(hullLost, defense.hullMax),
  };
}

/** Волна, о которой речь сейчас: идёт бой — о нём, тихо — о следующей. Один ответ на шапку, «Бой» и ИКАРа (bigplan 77). */
export const facedWave = (state: NextWaveInput, now: number): WaveOutlook | null => currentWave(state, now) ?? nextWave(state);

/**
 * Самая сильная волна, которую база отобьёт без потерь: с ней игрок сравнивает следующую. `share` — какая часть врагов
 * придёт: у учебной волны их меньше, и держит база таких больше (bigplan 77).
 */
export function heldPower(state: DefenseInput, share = 1): number {
  const defense = waveDefenseOf(state);
  // Мера обороны, а не дня: недочиненный корпус на неё не влияет.
  const whole = { ...defense, hull: defense.hullMax };
  const holds = (power: number) => isCleanWave(playWave(whole, power, share).hullLost / Math.max(1, whole.hullMax));
  let low = 0;
  let high = 1;
  while (holds(high) && high < 1e9) {
    low = high;
    high *= 2;
  }
  for (let i = 0; i < 8; i++) {
    const middle = (low + high) / 2;
    if (holds(middle)) low = middle;
    else high = middle;
  }
  return low;
}

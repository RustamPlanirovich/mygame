/**
 * ДЕРЖИТСЯ ЛИ ПЛАТФОРМА — ОДИН ОТВЕТ НА ВСЕХ (bigplan 73).
 *
 * Карточка писала «ПОД АТАКОЙ» красным на каждую волну — раз в две минуты у каждой платформы, хотя почти все
 * отбиваются сами, а плашка над полем в это же время спокойно говорила «Оборона держит». Теперь карточка,
 * плашка и раздел «Бой» берут одни и те же числа (platformDefense.ts — ими же считает шаг игры), и красное —
 * только у платформы, которая погибнет, если ничего не сделать.
 */

import type { Building, FleetState, GameState, GalaxyId, PlatformFuel, ResourceType, Ship, SpacePlatform } from '../gameTypes';
import { GALAXIES } from '../constants/galaxies';
import { plural } from '../i18n/plural';
import { D, formatNumber } from '../math/format';
import { aggregatePolicyEffects } from '../production/policyEffects';
import { coverage } from './energyBalance';
import { fleetFireShare, fleetRoster } from './fleetBattle';
import { galaxyEffectsOf } from './galaxyBonuses';
import { formatRemaining } from './jobs';
import {
  computePlatformDefense,
  computePlatformThreat,
  emptyPlatformDefense,
  platformDefenseDps,
  platformShieldMax,
  PLATFORM_TURRET_IDS,
  type PlatformDefenseLoadout,
  type PlatformThreat,
} from './platformDefense';
import {
  fightOutcome,
  forecastPlatform,
  holdsEverything,
  type PlatformBattleEnergy,
  type PlatformFacts,
  type PlatformForecast,
} from './platformForecast';
import { isFuelOut } from './platformFuel';
import { computePlatformTick, withoutDisabledTiles } from './platformProduction';
import { PLATFORM_WAVE_INTERVAL_SECONDS } from './platformWaves';

/** Что у всех платформ общее: каталог, флот, политики, бонусы галактик. */
export interface PlatformBattleContext {
  buildingsById: Map<string, Building>;
  ships: Ship[];
  /** Множители боя платформы: политики и процедурные галактики. */
  policy: { damage: number; defense: number };
  fleetDamage: number;
  /** Вылетит ли резерв сам и уходят ли раненые в док. */
  autoDefend: boolean;
  autoRetreat: boolean;
  /** Секунд между волнами — с политикой «реже нападают». */
  waveInterval: number;
}

/** По частям, а не всем состоянием: панель держит результат, пока не сменилась ни одна из них. */
export function platformBattleContext(
  buildings: readonly Building[],
  fleet: Pick<FleetState, 'ships' | 'autoDefend' | 'autoRetreat'>,
  activePolicies: GameState['politics']['activePolicies'],
  galaxies: GameState['proceduralGalaxies']['galaxies'],
): PlatformBattleContext {
  const { specials } = aggregatePolicyEffects(activePolicies);
  // Как в бою: броню платформ и урон кораблей поднимают и процедурные галактики.
  const bonus = galaxyEffectsOf(galaxies);
  return {
    buildingsById: new Map(buildings.map((b) => [b.id, b])),
    ships: fleet.ships,
    policy: { damage: specials.damage, defense: specials.defense * bonus.platforms },
    fleetDamage: specials.damage * bonus.fleet,
    autoDefend: fleet.autoDefend,
    autoRetreat: fleet.autoRetreat !== false,
    waveInterval: PLATFORM_WAVE_INTERVAL_SECONDS.get() * specials.waveInterval,
  };
}

export interface PlatformBattle {
  defense: PlatformDefenseLoadout;
  threat: PlatformThreat;
  /** Корабли на посту, кроме тех, что в доке. */
  guards: number;
  /** Обесточенная турель не стреляет. */
  powered: boolean;
  /** Станции с пустым баком: вторая станция рядом не поможет. */
  fuelOut: PlatformFuel[];
  /** Бак опустеет раньше, чем кончится ближайшая волна. */
  fuelEndsSoon: boolean;
  energy: PlatformBattleEnergy;
  /** Что будет со следующими волнами; null — волна уже идёт. */
  forecast: PlatformForecast | null;
}

/** Столько после прихода волны бак ещё обязан продержаться: столько примерно и длится бой. */
const FIGHT_FUEL_SECONDS = 60;
/** Длина пробного шага: по ней считаются только ставки. */
const PROBE_SECONDS = 0.2;

/** Энергия платформы в тишине и в бою — тем же расчётом, что у шага игры. */
function battleEnergy(platform: SpacePlatform, ctx: PlatformBattleContext, untilWave: number): { energy: PlatformBattleEnergy; fuelEndsSoon: boolean } {
  const { grid, resources } = platform;
  const stock = resources?.energy;
  if (!stock) {
    // Платформа до первого шага: склада ещё нет, верим тому, что шаг записал, а не записал — что энергия есть.
    const share = platform.status?.energyEfficiency ?? 1;
    return { energy: { stock: 0, cap: 0, production: share, calm: 0, battle: 1 }, fuelEndsSoon: false };
  }
  const probe = (underAttack: boolean, without: readonly ResourceType[] = []) => {
    const left = { ...resources };
    for (const res of without) if (left[res]) left[res] = { ...left[res], amount: D(0) };
    return computePlatformTick({
      tiles: withoutDisabledTiles(grid),
      tileJobs: grid.tileJobs,
      tileLevels: grid.tileLevels,
      deposits: grid.deposits,
      buildingsById: ctx.buildingsById,
      resources: left,
      dt: PROBE_SECONDS,
      miningBonus: 1,
      galaxyBonuses: GALAXIES[platform.galaxyId]?.resourceBonuses,
      underAttack,
      fuelGrace: without.length > 0 ? 0 : platform.fuelGrace,
    }).status;
  };
  const calm = probe(false);
  const ending = calm.fuel.filter((f) => f.left !== null && f.left < untilWave + FIGHT_FUEL_SECONDS).map((f) => f.resource);
  const battle = probe(true, ending);
  return {
    energy: {
      stock: stock.amount.toNumber(),
      cap: stock.max.toNumber(),
      production: battle.energyProduction,
      calm: calm.energyConsumption,
      battle: battle.energyConsumption,
    },
    fuelEndsSoon: ending.length > 0,
  };
}

const toughnessOf = (platform: SpacePlatform): number => platform.maxHp.add(platform.maxArmor).add(platform.shieldMaxHp).toNumber();

export function platformBattle(platform: SpacePlatform, ctx: PlatformBattleContext, now: number): PlatformBattle {
  const defenseWith = (extra: number): PlatformDefenseLoadout =>
    computePlatformDefense({
      tiles: extra > 0 ? withTurrets(platform.grid.tiles, extra) : platform.grid.tiles,
      tileJobs: platform.grid.tileJobs,
      tileDisabled: platform.grid.tileDisabled,
      buildingsById: ctx.buildingsById,
      defenseLevel: platform.upgrades?.defense,
      policy: ctx.policy,
    });
  const defense = defenseWith(0);
  // Корабли на посту — та же сводка, что в боевом блоке тика: с флагманом и без тех, что в доке.
  const guards = fleetRoster(ctx.ships).posts.get(platform.id) ?? null;
  const toughness = toughnessOf(platform);
  const { enemies, nextWaveAt } = platform.combat;
  const attacked = enemies.some((e) => e.hp.gt(0)) && platform.hp.gt(0);
  const untilWave = attacked ? 0 : Math.max(0, (nextWaveAt - now) / 1000);
  const { energy, fuelEndsSoon } = battleEnergy(platform, ctx, untilWave);

  // `status` считает тик и в сейв не пишет: до первого шага считаем, что энергия есть.
  const share = attacked ? coverage(energy.stock + energy.production, energy.battle) : platform.status?.energyEfficiency ?? 1;
  const threat = computePlatformThreat({
    hp: platform.hp,
    maxHp: platform.maxHp,
    armor: platform.armor,
    shieldHp: platform.shieldHp,
    enemies,
    defenseDps: platformDefenseDps(defense, share, D((guards?.dps ?? 0) * ctx.fleetDamage)),
    // Часть огня принимает флот — на срок до разрушения это влияет так же, как бронепластина.
    damageTakenMultiplier: defense.damageTakenMultiplier * (1 - fleetFireShare(guards, toughness)),
    nextWaveAt,
    now,
  });

  const facts: PlatformFacts = {
    id: platform.id,
    galaxyId: platform.galaxyId,
    hull: { hp: platform.hp, armor: platform.armor, shieldHp: platform.shieldHp },
    shieldMaxHp: platform.shieldMaxHp,
    toughness,
    defenseWith,
    energy,
    ships: ctx.ships,
    autoDefend: ctx.autoDefend,
    autoRetreat: ctx.autoRetreat,
    fleetDamage: ctx.fleetDamage,
    waveInterval: ctx.waveInterval,
    untilWave,
  };
  return {
    defense,
    guards: guards?.count ?? 0,
    powered: share > 0,
    fuelOut: (platform.status?.fuel ?? []).filter(isFuelOut),
    fuelEndsSoon,
    energy,
    threat: attacked ? withOutcome(threat, facts, enemies) : threat,
    forecast: attacked || platform.hp.lte(0) ? null : forecastPlatform(facts),
  };
}

/** Клетки с добавкой турелей: сводке обороны координаты безразличны. */
const withTurrets = (tiles: Record<string, string>, extra: number): Record<string, string> => ({
  ...tiles,
  ...Object.fromEntries(Array.from({ length: extra }, (_, i) => [`+${i}`, PLATFORM_TURRET_IDS[0]])),
});

/**
 * Исход идущего боя — прогоном, а не делением запаса на урон: убитый враг больше не стреляет, и «погибнет через минуту»
 * висело над платформой, которая волну отбивала.
 */
function withOutcome(threat: PlatformThreat, facts: PlatformFacts, enemies: SpacePlatform['combat']['enemies']): PlatformThreat {
  if (threat.level === 'destroyed' || threat.level === 'calm') return threat;
  const { survives, seconds } = fightOutcome(facts, enemies);
  if (survives) return { ...threat, level: 'holding', secondsToClear: seconds };
  return { ...threat, level: threat.defenseDps.gt(0) ? 'losing' : 'undefended', secondsToDestruction: seconds };
}

/** Сколько «Защитных Турелей» нужно новой платформе в этой галактике, чтобы держать любую волну; null — одними турелями не обойтись. */
export function turretsForNewPlatform(galaxyId: GalaxyId, ctx: PlatformBattleContext, hull: { hp: number; armor: number }): number | null {
  const shield = platformShieldMax(0, emptyPlatformDefense().shieldMaxHp);
  return forecastPlatform({
    id: `new:${galaxyId}`,
    galaxyId,
    hull: { hp: D(hull.hp), armor: D(hull.armor), shieldHp: shield },
    shieldMaxHp: shield,
    toughness: hull.hp + hull.armor + shield.toNumber(),
    defenseWith: (extra) => computePlatformDefense({ tiles: withTurrets({}, extra), buildingsById: ctx.buildingsById, policy: ctx.policy }),
    energy: { stock: 0, cap: 0, production: 1, calm: 0, battle: 1 },
    ships: [],
    autoDefend: false,
    autoRetreat: true,
    fleetDamage: 1,
    waveInterval: ctx.waveInterval,
    untilWave: 0,
  }).turretsNeeded;
}

export interface PlatformVerdict {
  text: string;
  tone: 'danger' | 'warning' | 'ok';
}

/** Ниже этой доли корпус — уже не «всё в порядке»: следующая волна может оказаться последней. */
const DAMAGED_HULL_RATIO = 0.5;

/**
 * «корпус 6%» — или null, когда чинить не к спеху (bigplan 71, Б31). Платформа с корпусом 58 из 1000
 * числилась «под защитой»: статус смотрел только на турели. Одно правило на карточку и плашку.
 */
export function platformHullWarning(hullRatio: number): string | null {
  if (hullRatio >= DAMAGED_HULL_RATIO) return null;
  return `корпус ${Math.max(1, Math.round(hullRatio * 100))}%`;
}

const inTime = (seconds: number | null) => (seconds === null ? 'неизвестно когда' : `через ${formatRemaining(seconds * 1000)}`);

/** Чего не хватает, чтобы держать любую волну, — одной короткой фразой. */
function remedyOf({ forecast, energy, fuelEndsSoon }: PlatformBattle): string {
  if (fuelEndsSoon) return 'привезите топливо станциям';
  const need = forecast?.turretsNeeded;
  if (need === 0) return `нужно ещё ${formatNumber(D(energy.battle - energy.production))} ⚡/с на время боя`;
  if (!need) return 'одних турелей мало, нужны щиты и бронепластины';
  return need === 1 ? 'нужна ещё одна турель' : `нужно ещё ${need} ${plural(need, 'турель', 'турели', 'турелей')}`;
}

/**
 * Строка состояния платформы: и для карточки, и для плашки, и для списка в «Бою». «Под защитой» — только если платформа
 * отобьёт любую волну этой галактики: сколько их она выдержит, посчитано боем (platformForecast.ts, bigplan 77).
 */
export function platformVerdict(battle: PlatformBattle): PlatformVerdict {
  const { threat, defense, guards, powered, forecast } = battle;
  const starved = defense.turretCount > 0 && !powered;
  switch (threat.level) {
    case 'destroyed':
      return { tone: 'danger', text: 'Уничтожена' };
    case 'undefended':
      return {
        tone: 'danger',
        text: `Погибнет ${inTime(threat.secondsToDestruction)}: ${starved ? 'турели без энергии' : 'обороны нет'}`,
      };
    case 'losing':
      return { tone: 'danger', text: `Погибнет ${inTime(threat.secondsToDestruction)}: оборона не успевает` };
    case 'holding':
      return { tone: 'ok', text: `Атака: держится, волна отбита ${inTime(threat.secondsToClear)}` };
    default: {
      const wave = threat.secondsToNextWave > 0 ? `волна ${inTime(threat.secondsToNextWave)}` : 'врагов нет';
      const hull = platformHullWarning(threat.hullRatio);
      const also = hull ? `, ${hull}` : '';
      if (defense.turretCount === 0 && guards === 0) return { tone: 'warning', text: `Обороны нет${also} · ${wave}` };
      if (starved && guards === 0) return { tone: 'warning', text: `Турели без энергии${also} · ${wave}` };
      if (hull) return { tone: 'warning', text: `Повреждена, ${hull}: почините · ${wave}` };
      if (!forecast || holdsEverything(forecast)) return { tone: 'ok', text: `Под защитой · ${wave}` };
      if (forecast.reserve) return { tone: 'ok', text: `Под защитой вместе с резервом флота · ${wave}` };
      const remedy = remedyOf(battle);
      if (forecast.waves === 0) return { tone: 'warning', text: `Сильную волну не выдержит: ${remedy} · ${wave}` };
      if (!forecast.bosses) return { tone: 'warning', text: `Волну боссов не выдержит: ${remedy} · ${wave}` };
      const left = `${forecast.waves} ${plural(forecast.waves, 'сильную волну', 'сильные волны', 'сильных волн')}`;
      return { tone: 'warning', text: `Выдержит ещё ${left}, чтобы держать всегда, ${remedy} · ${wave}` };
    }
  }
}

export interface PlatformView {
  platform: SpacePlatform;
  battle: PlatformBattle;
  verdict: PlatformVerdict;
}

/** Все платформы с приговором, в порядке показа. */
export const platformViews = (platforms: readonly SpacePlatform[], ctx: PlatformBattleContext, now: number): PlatformView[] =>
  sortPlatforms(
    platforms.map((platform) => {
      const battle = platformBattle(platform, ctx, now);
      return { platform, battle, verdict: platformVerdict(battle) };
    }),
  );

const GALAXY_ORDER = Object.keys(GALAXIES);
const orderOf = (galaxyId: string): number => {
  const at = GALAXY_ORDER.indexOf(galaxyId);
  return at < 0 ? GALAXY_ORDER.length : at;
};

/**
 * Порядок карточек: сначала те, что гибнут, дальше — по галактикам каталога. Отбивающиеся наверх не поднимаем:
 * волны идут раз в две минуты, и карточки прыгали бы под пальцем.
 */
export function sortPlatforms<T extends { platform: Pick<SpacePlatform, 'galaxyId'>; verdict: PlatformVerdict }>(views: readonly T[]): T[] {
  const lost = (view: T) => (view.verdict.tone === 'danger' ? 0 : 1);
  return [...views].sort((a, b) => lost(a) - lost(b) || orderOf(a.platform.galaxyId) - orderOf(b.platform.galaxyId));
}

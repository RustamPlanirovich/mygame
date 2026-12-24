/**
 * ДЕРЖИТСЯ ЛИ ПЛАТФОРМА — ОДИН ОТВЕТ НА ВСЕХ (bigplan 73).
 *
 * Карточка писала «ПОД АТАКОЙ» красным на каждую волну — раз в две минуты у каждой платформы, хотя почти все
 * отбиваются сами, а плашка над полем в это же время спокойно говорила «Оборона держит». Теперь карточка,
 * плашка и раздел «Бой» берут одни и те же числа (platformDefense.ts — ими же считает шаг игры), и красное —
 * только у платформы, которая погибнет, если ничего не сделать.
 */

import type { Building, GameState, PlatformFuel, Ship, SpacePlatform } from '../gameTypes';
import { GALAXIES } from '../constants/galaxies';
import { D } from '../math/format';
import { aggregatePolicyEffects } from '../production/policyEffects';
import { fleetFireShare, fleetRoster } from './fleetBattle';
import { galaxyEffectsOf } from './galaxyBonuses';
import { formatRemaining } from './jobs';
import {
  computePlatformDefense,
  computePlatformThreat,
  platformDefenseDps,
  type PlatformDefenseLoadout,
  type PlatformThreat,
} from './platformDefense';
import { isFuelOut } from './platformFuel';

/** Что у всех платформ общее: каталог, флот, политики, бонусы галактик. */
export interface PlatformBattleContext {
  buildingsById: Map<string, Building>;
  ships: Ship[];
  /** Множители боя платформы: политики и процедурные галактики. */
  policy: { damage: number; defense: number };
  fleetDamage: number;
}

/** По частям, а не всем состоянием: панель держит результат, пока не сменилась ни одна из них. */
export function platformBattleContext(
  buildings: readonly Building[],
  ships: Ship[],
  activePolicies: GameState['politics']['activePolicies'],
  galaxies: GameState['proceduralGalaxies']['galaxies'],
): PlatformBattleContext {
  const { specials } = aggregatePolicyEffects(activePolicies);
  // Как в бою: броню платформ и урон кораблей поднимают и процедурные галактики.
  const bonus = galaxyEffectsOf(galaxies);
  return {
    buildingsById: new Map(buildings.map((b) => [b.id, b])),
    ships,
    policy: { ...specials, defense: specials.defense * bonus.platforms },
    fleetDamage: specials.damage * bonus.fleet,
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
}

export function platformBattle(platform: SpacePlatform, ctx: PlatformBattleContext, now: number): PlatformBattle {
  const defense = computePlatformDefense({
    tiles: platform.grid.tiles,
    tileJobs: platform.grid.tileJobs,
    tileDisabled: platform.grid.tileDisabled,
    buildingsById: ctx.buildingsById,
    defenseLevel: platform.upgrades?.defense,
    policy: ctx.policy,
  });
  // Корабли на посту — та же сводка, что в боевом блоке тика: с флагманом и без тех, что в доке.
  const guards = fleetRoster(ctx.ships).posts.get(platform.id) ?? null;
  const fireShare = fleetFireShare(guards, platform.maxHp.add(platform.maxArmor).add(platform.shieldMaxHp).toNumber());
  // `status` считает тик и в сейв не пишет: до первого шага считаем, что энергия есть.
  const energy = platform.status?.energyEfficiency ?? 1;
  return {
    defense,
    guards: guards?.count ?? 0,
    powered: energy > 0,
    fuelOut: (platform.status?.fuel ?? []).filter(isFuelOut),
    threat: computePlatformThreat({
      hp: platform.hp,
      maxHp: platform.maxHp,
      armor: platform.armor,
      shieldHp: platform.shieldHp,
      enemies: platform.combat.enemies,
      defenseDps: platformDefenseDps(defense, energy, D((guards?.dps ?? 0) * ctx.fleetDamage)),
      // Часть огня принимает флот — на срок до разрушения это влияет так же, как бронепластина.
      damageTakenMultiplier: defense.damageTakenMultiplier * (1 - fireShare),
      nextWaveAt: platform.combat.nextWaveAt,
      now,
    }),
  };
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

/** Строка состояния платформы: и для карточки, и для списка в «Бою». */
export function platformVerdict({ threat, defense, guards, powered }: PlatformBattle): PlatformVerdict {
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
      return { tone: 'ok', text: `Под защитой · ${wave}` };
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

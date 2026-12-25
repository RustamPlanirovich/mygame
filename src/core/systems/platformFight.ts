/**
 * ШАГ БОЯ У ПЛАТФОРМЫ — ОДИН НА ИГРУ И НА ПРОГНОЗ (bigplan 77).
 *
 * Карточка обещала «Под защитой» платформе с одной турелью, и ближайшая сильная волна сносила её целиком: приговор
 * смотрел, есть ли турель, а бой шёл своим кодом в шаге игры. Теперь шаг и прогноз (platformForecast.ts) зовут эти две
 * функции, и второго мнения о том, кто победит, в игре нет.
 */
import type Decimal from 'break_eternity.js';
import type { PlatformEnemy } from '../gameTypes';
import { D } from '../math/format';
import { dpsToClear, fleetFireShare, type FleetSession, type PostForce } from './fleetBattle';
import { applyPlatformDamage, platformDefenseDps, type PlatformDefenseLoadout, type PlatformHull } from './platformDefense';

const ZERO = D(0);

export interface PlatformForce {
  /** Корабли на посту — вместе с вызванными из резерва. */
  guards: PostForce | null;
  /** Урон обороны в секунду: турели по доле энергии и флот. */
  dps: Decimal;
  /** Доля урона врагов, которую принимает на себя флот. */
  fireShare: number;
}

/** Кто выходит на бой. Резерв вылетает, только если турели не успевают сами: корабли изнашиваются (аудит 12.2026, п. 147). */
export function gatherPlatformForce(input: {
  id: string;
  enemies: readonly PlatformEnemy[];
  defense: PlatformDefenseLoadout;
  energyEfficiency: number;
  /** Корпус, броня и щит платформы целиком: по этому запасу флот делит с ней огонь. */
  toughness: number;
  fleet: FleetSession;
}): PlatformForce {
  const { id, enemies, defense, fleet } = input;
  const turrets = platformDefenseDps(defense, input.energyEfficiency);
  fleet.engage(id, () => dpsToClear(enemies.reduce((sum, e) => sum + e.hp.toNumber(), 0)) - turrets.toNumber());
  const guards = fleet.force(id);
  return { guards, dps: turrets.add(fleet.dps(id)), fireShare: fleetFireShare(guards, input.toughness) };
}

export interface PlatformFightStep {
  hull: PlatformHull;
  alive: PlatformEnemy[];
  dead: PlatformEnemy[];
  /** Урон врагов по платформе в секунду — уже без доли флота. */
  damagePerSecond: Decimal;
}

/** Обмен огнём за `dt` секунд. Урон обороны делится между врагами поровну; флот платит за свою долю огня прочностью. */
export function stepPlatformFight(input: {
  id: string;
  hull: PlatformHull;
  enemies: readonly PlatformEnemy[];
  defense: PlatformDefenseLoadout;
  force: PlatformForce;
  fleet: FleetSession;
  dt: number;
}): PlatformFightStep {
  const { id, enemies, force, fleet, dt } = input;
  const perEnemy = force.dps.mul(dt).div(Math.max(1, enemies.length));

  let incoming = ZERO;
  const alive: PlatformEnemy[] = [];
  const dead: PlatformEnemy[] = [];
  for (const enemy of enemies) {
    if (enemy.hp.lte(0)) {
      dead.push(enemy);
      continue;
    }
    incoming = incoming.add((enemy.dps || D(10)).mul(dt));
    const hit = { ...enemy, hp: enemy.hp.sub(perEnemy).max(0) };
    (hit.hp.gt(0) ? alive : dead).push(hit);
  }

  if (force.guards) {
    fleet.reward(id, dead.reduce((sum, e) => sum + e.level, 0));
    const total = incoming.toNumber();
    fleet.hit(id, total * force.fireShare, dt > 0 ? total / dt / enemies.length : 0);
    incoming = incoming.mul(1 - force.fireShare);
  }

  return {
    // Щит → броня → корпус; бронепластины режут урон до щита (platformDefense.ts).
    hull: applyPlatformDamage(input.hull, incoming, input.defense.damageTakenMultiplier),
    alive,
    dead,
    damagePerSecond: incoming.div(dt > 0 ? dt : 1),
  };
}

/** Щит восстанавливается только в тишине; броню и корпус возвращает один ремонт. */
export const restPlatformShield = (shieldHp: Decimal, regenPerSecond: Decimal, shieldMaxHp: Decimal, seconds: number): Decimal =>
  D(shieldHp).add(D(regenPerSecond).mul(seconds)).min(D(shieldMaxHp));

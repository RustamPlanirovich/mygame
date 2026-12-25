/**
 * СИЛА ОДНОГО ОБОРОННОГО ЗДАНИЯ, КАК В БОЮ (bigplan 77).
 *
 * Завод в карточке показывает выпуск со всеми прибавками, а турель — паспорт: «Урон 3.00/с» при настоящих десяти.
 * Игрок решал, что исследования ей не помогают, и ставил лишние. Формул здесь нет: базу считает прогноз волны,
 * платформу — её собственная сводка обороны.
 */
import type { Building, SpacePlatform } from '../gameTypes';
import { formatNumber } from '../math/format';
import { aggregatePolicyEffects } from '../production/policyEffects';
import { BASE_SHIELD_ID, BASE_TURRET_ID } from './baseDefenseStatus';
import { PLATFORM_RADAR_IDS, PLATFORM_TURRET_IDS, computePlatformDefense } from './platformDefense';
import { baseDefenseUnit, type DefenseUnitInput } from './waveForecast';

/** Во сколько раз числа в бою отличаются от паспорта. */
export interface DefenseForce {
  damage: number;
  shield: number;
  regen: number;
  energy: number;
}

export const PASSPORT_FORCE: DefenseForce = { damage: 1, shield: 1, regen: 1, energy: 1 };

const SELF = 'self';

export function defenseForce(
  building: Pick<Building, 'id' | 'combat' | 'defense'>,
  state: DefenseUnitInput,
  platform: Pick<SpacePlatform, 'grid'> | null,
): DefenseForce {
  const { combat, defense } = building;
  if (platform) {
    // Щиты платформы работают по паспорту; турелям помогают радары и военные политики.
    if (!combat || !(PLATFORM_TURRET_IDS as readonly string[]).includes(building.id)) return PASSPORT_FORCE;
    const { tiles, tileJobs, tileDisabled } = platform.grid;
    const radars = Object.fromEntries(Object.entries(tiles).filter(([, id]) => (PLATFORM_RADAR_IDS as readonly string[]).includes(id)));
    const { turretDps } = computePlatformDefense({
      tiles: { ...radars, [SELF]: building.id },
      tileJobs,
      tileDisabled,
      buildingsById: new Map(state.buildings.map((b) => [b.id, b])),
      policy: aggregatePolicyEffects(state.politics.activePolicies).specials,
    });
    return { ...PASSPORT_FORCE, damage: turretDps.div(combat.dps).toNumber() };
  }
  if (building.id === BASE_TURRET_ID && combat) {
    const unit = baseDefenseUnit(state);
    return { ...PASSPORT_FORCE, damage: unit.turretDps.div(combat.dps).toNumber(), energy: unit.energy };
  }
  if (building.id === BASE_SHIELD_ID && defense) {
    const unit = baseDefenseUnit(state);
    return {
      ...PASSPORT_FORCE,
      shield: unit.shieldMax.div(defense.shieldMaxHp).toNumber(),
      regen: unit.shieldRegen.div(defense.shieldRegenPerSecond).toNumber(),
      energy: unit.energy,
    };
  }
  return PASSPORT_FORCE;
}

/**
 * Паспортные числа, которые в бою другие; null — отличий нет. Совпавшее не называем: «Щит 35, по паспорту — щит 35;
 * остальное дают улучшения» читается ошибкой.
 */
export function passportGap({ combat, defense }: Pick<Building, 'combat' | 'defense'>, force: DefenseForce): string | null {
  const differs = (times: number) => Math.abs(times - 1) >= 0.01;
  const parts = [
    combat && differs(force.damage) && `урон ${formatNumber(combat.dps)}/с`,
    defense && differs(force.shield) && `щит ${formatNumber(defense.shieldMaxHp)}`,
    defense && differs(force.regen) && `восстановление ${formatNumber(defense.shieldRegenPerSecond)}/с`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

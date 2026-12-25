import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { computeAegisShieldBoostMultiplier, computeAegisTurretOverdriveMultiplier } from '../constants/aegis';
import { computeCombatMultiplier } from '../constants/progression';
import type { SpacePlatform } from '../gameTypes';
import { defenseText } from './buildingOutput';
import { PASSPORT_FORCE, defenseForce, passportGap } from './defenseForce';
import type { DefenseUnitInput } from './waveForecast';

const byId = (id: string) => BUILDINGS_WITH_PROXIMITY.find((b) => b.id === id)!;

const state = (over: { protocols?: number; overdrive?: number; shield?: number; policies?: string[] } = {}): DefenseUnitInput =>
  ({
    aegis: { levels: { turret_overdrive: over.overdrive ?? 0, shield_boost: over.shield ?? 0 } },
    artifacts: { discovered: [], equipped: [] },
    buildings: BUILDINGS_WITH_PROXIMITY,
    megastructures: { built: [] },
    politics: { activePolicies: over.policies ?? [] },
    prestige: { prestigeCount: 0, upgrades: {}, blueprints: [] },
    research: { levels: { combat_protocols: over.protocols ?? 0 } },
  }) as unknown as DefenseUnitInput;

const platform = (tiles: Record<string, string>) => ({ grid: { tiles, tileJobs: {}, tileDisabled: {} } }) as unknown as SpacePlatform;

describe('сила оборонного здания в бою (bigplan 77)', () => {
  it('турель считает исследования и Ядро: «Урон 3.00/с» при настоящих десяти', () => {
    const turret = byId('turret_mk1');
    expect(defenseForce(turret, state(), null)).toEqual(PASSPORT_FORCE);
    const force = defenseForce(turret, state({ protocols: 10, overdrive: 9 }), null);
    const times = computeCombatMultiplier({ combat_protocols: 10 } as never).toNumber() * computeAegisTurretOverdriveMultiplier(9);
    expect(times).toBeGreaterThan(3);
    expect(force.damage).toBeCloseTo(times, 9);
    expect(passportGap(turret, force)).toBe('урон 3.00/с');
    expect(passportGap(turret, PASSPORT_FORCE)).toBeNull();
    expect(defenseText(turret, force)).toContain(`Урон ${(3 * times).toFixed(1)}/с`);
  });

  it('щит восстанавливается быстрее, а запас от исследований не растёт', () => {
    const shield = byId('shield_mk1');
    const force = defenseForce(shield, state({ protocols: 10, shield: 5 }), null);
    expect(force.shield).toBe(1);
    expect(force.regen).toBeCloseTo(2 * computeAegisShieldBoostMultiplier(5), 9);
    // Запас совпал с паспортом — в пояснении его нет.
    expect(passportGap(shield, force)).toMatch(/^восстановление /);
  });

  it('на платформе турели помогают её радары, а исследования базы — нет', () => {
    const turret = byId('defense_turret_mk1');
    const at = (tiles: Record<string, string>) => defenseForce(turret, state({ protocols: 10 }), platform(tiles)).damage;
    expect(at({ '0,0': turret.id, '1,0': turret.id })).toBe(1);
    expect(at({ '0,0': turret.id, '1,0': 'radar_station_mk1' })).toBeGreaterThan(1);
  });

  it('заводу сказать нечего', () => {
    const miner = byId('miner_mk1');
    expect(passportGap(miner, defenseForce(miner, state({ protocols: 10 }), null))).toBeNull();
  });
});

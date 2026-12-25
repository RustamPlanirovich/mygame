import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { isCurrencyBuilding } from '../production/currencyRates';
import { canPlaceOnGrid, defenseGridOf, gridRefusal, strayBuildingText } from './defensePlacement';

describe('defensePlacement', () => {
  it('оборона платформы на базу не ставится', () => {
    for (const id of ['defense_turret_mk1', 'defense_turret_mk2', 'shield_generator_mk1', 'shield_generator_mk2', 'armor_plating_mk1']) {
      expect(defenseGridOf(id)).toBe('platform');
      expect(canPlaceOnGrid(id, 'base')).toBe(false);
      expect(canPlaceOnGrid(id, 'platform')).toBe(true);
    }
  });

  it('оборона базы на платформу не ставится', () => {
    for (const id of ['turret_mk1', 'shield_mk1']) {
      expect(canPlaceOnGrid(id, 'platform')).toBe(false);
      expect(canPlaceOnGrid(id, 'base')).toBe(true);
    }
  });

  it('здания, которые на платформе ничего не дают, ставятся только на базе (bigplan 77)', () => {
    const idle = BUILDINGS_WITH_PROXIMITY.filter((b) => isCurrencyBuilding(b.id) || Object.keys(b.productionMultipliers ?? {}).length > 0);
    expect(idle.length).toBeGreaterThan(5);
    for (const b of idle) {
      expect(canPlaceOnGrid(b.id, 'base'), b.id).toBe(true);
      expect(gridRefusal(b, 'platform'), b.id).toContain('ничего не даёт');
      expect(strayBuildingText(b.id, 'platform'), b.id).toContain('Снесите');
    }
    expect(gridRefusal({ id: 'turret_mk1', name: 'Турель' }, 'platform')).toContain('защищает только главную базу');
    expect(gridRefusal({ id: 'gas_well_mk1', name: 'Скважина' }, 'platform')).toBeNull();
  });

  it('радар и обычные здания ставятся куда угодно', () => {
    for (const id of ['radar_station_mk1', 'iron_mine', 'park_mk1']) {
      expect(defenseGridOf(id)).toBeNull();
      expect(canPlaceOnGrid(id, 'base')).toBe(true);
      expect(canPlaceOnGrid(id, 'platform')).toBe(true);
    }
  });
});

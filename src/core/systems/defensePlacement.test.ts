import { describe, expect, it } from 'vitest';
import { canPlaceOnGrid, defenseGridOf } from './defensePlacement';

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

  it('радар и обычные здания ставятся куда угодно', () => {
    for (const id of ['radar_station_mk1', 'iron_mine', 'park_mk1']) {
      expect(defenseGridOf(id)).toBeNull();
      expect(canPlaceOnGrid(id, 'base')).toBe(true);
      expect(canPlaceOnGrid(id, 'platform')).toBe(true);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { BASE_DAMAGE_PRODUCTION_PENALTY_MAX } from '../constants/combatParams';
import { hullOutputMultiplier } from './hullPenalty';
import { tileConditions, type TileConditionsInput } from './tileConditions';

const input = (over: Partial<TileConditionsInput> = {}): TileConditionsInput => ({
  resource: 'steel', mode: { name: 'Обычный', productionMultiplier: 1 }, energyEfficiency: 1, pollutionEfficiency: 1,
  proximity: 1, logistics: 1, culture: 1, happiness: 1, hull: 1, ...over,
});

describe('условия клетки (bigplan 71)', () => {
  it('разбитый корпус — причина, а не «все условия в норме»', () => {
    const hull = hullOutputMultiplier({ baseHp: D(20), baseMaxHp: D(100) });
    expect(hull).toBeCloseTo(1 - 0.8 * BASE_DAMAGE_PRODUCTION_PENALTY_MAX.get(), 9);
    const steel = tileConditions(input({ hull }));
    expect(steel.total).toBeCloseTo(hull, 9);
    expect(steel.factors).toEqual([{ label: 'корпус базы', value: hull }]);
    // Штраф корпуса — на весь шаг: электростанции он режет тоже, а загрязнение — нет.
    expect(tileConditions(input({ resource: 'energy', hull, pollutionEfficiency: 0.5 }))).toEqual({
      total: hull, factors: [{ label: 'корпус базы', value: hull }],
    });
  });

  it('целый корпус и норма во всём — сто процентов без единой причины', () => {
    expect(hullOutputMultiplier({ baseHp: D(100), baseMaxHp: D(100) })).toBe(1);
    expect(tileConditions(input({ pollutionEfficiency: 0.9995 })).factors).toEqual([]);
  });
});

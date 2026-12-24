/**
 * Совет «поставьте ещё турель» называет конденсатор, если она не влезает в накопитель (bigplan 71).
 */
import { describe, expect, it } from 'vitest';
import { getTunedBuildingCatalog } from '../constants/buildings';
import { INITIAL_POLITICS, INITIAL_PRESTIGE, INITIAL_RESOURCES } from '../constants/initialState';
import { D } from '../math/format';
import { BASE_TURRET_ID } from './baseDefenseStatus';
import { defenseStorageHint, type DefenseAdviceInput } from './defenseAdvice';

function state(turrets: number, capacity: number): DefenseAdviceInput {
  return {
    buildings: getTunedBuildingCatalog().map((b) => (b.id === BASE_TURRET_ID ? { ...b, count: turrets } : b)),
    politics: INITIAL_POLITICS,
    prestige: INITIAL_PRESTIGE,
    maps: { currentMapId: null },
    resources: { ...INITIAL_RESOURCES, energy: { ...INITIAL_RESOURCES.energy, max: D(capacity) } },
  } as unknown as DefenseAdviceInput;
}

describe('совет про оборону и накопитель', () => {
  it('первая турель в стартовый накопитель влезает, щит — нет', () => {
    const hint = defenseStorageHint(state(0, 500))!;
    expect(hint).not.toContain('турель');
    expect(hint).toContain('на щит (650 ⚡) нужны ещё 3 × «Малый Конденсатор»');
  });

  it('второй турели не хватает одного конденсатора, щиту — трёх', () => {
    expect(defenseStorageHint(state(1, 500))).toBe(
      'Накопитель держит 500 ⚡: на турель (531 ⚡) нужен ещё 1 × «Малый Конденсатор», на щит (650 ⚡) — 3.',
    );
  });

  it('накопитель вырос — подсказки нет', () => {
    expect(defenseStorageHint(state(1, 650))).toBeNull();
  });
});

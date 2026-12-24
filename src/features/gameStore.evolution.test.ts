/**
 * Эволюция зданий на настоящем сторе (аудит 12.2026, п. 50): ключи таблицы есть в каталоге, а
 * ступень, за которую заплачено, действительно поднимает выпуск.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILDING_EVOLUTIONS, evolutionSteps, getNextEvolution } from '../core/constants/buildingEvolutions';
import { D } from '../core/math/format';
import { setTuningOverrides } from '../core/tuning/tuning';
import { useGameStore } from './gameStore';
import { getTunedBuildingCatalog } from '../core/constants/buildings';

const S = () => useGameStore.getState();

beforeEach(() => S().resetGame());
afterEach(() => setTuningOverrides({}));

describe('таблица эволюций', () => {
  const catalog = new Map(getTunedBuildingCatalog().map((b) => [b.id as string, b]));

  // Множитель ступени умножает `production` здания: у склада, турели, щита и лаборатории его нет.
  it.each(Object.keys(BUILDING_EVOLUTIONS))('%s: здание есть и ему есть что умножать', (id) => {
    const building = catalog.get(id);
    expect(building).toBeDefined();
    expect(BUILDING_EVOLUTIONS[id].buildingType).toBe(id);
    expect(Object.keys(building!.production ?? {}).length).toBeGreaterThan(0);
  });

  it('ступени у всех зданий одни: справка показывает их одной таблицей (bigplan 73)', () => {
    for (const { tiers } of Object.values(BUILDING_EVOLUTIONS)) {
      expect(tiers.map(({ level, multiplier }) => ({ level, multiplier }))).toEqual(evolutionSteps());
    }
  });

  it('пороги 20/40/60 и правятся в редакторе', () => {
    expect([0, 1, 2].map((t) => getNextEvolution('miner_mk1', t)?.level)).toEqual([20, 40, 60]);
    setTuningOverrides({ 'evolution.level_1': 25 });
    expect(getNextEvolution('miner_mk1', 0)?.level).toBe(25);
  });
});

describe('evolveBuildingAt', () => {
  const at = { x: 3, y: 3 };
  const setup = (level: number) =>
    useGameStore.setState((s) => ({
      grid: { ...s.grid, tiles: { '3,3': 'solar_panel_mk1' }, tileLevels: { '3,3': level }, tileEvolutionLevels: {} },
      buildings: s.buildings.map((b) => ({ ...b, count: b.id === 'solar_panel_mk1' ? 1 : 0 })),
      ascension: { ...s.ascension, unlocks: { ...s.ascension.unlocks, buildingEvolution: true } },
      currency: { ...s.currency, credits: D(1e6) },
      prestige: { ...s.prestige, availableQuantumPoints: 100 },
    }));
  /** Прирост энергии базы за секунду. */
  const energyPerSecond = () => {
    useGameStore.setState((s) => ({
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '0' } } },
    }));
    S().tick(1);
    return D(S().grid.buffers.base?.energy ?? 0).toNumber();
  };

  it('с двадцатого уровня солнечная панель даёт вдвое больше', () => {
    setup(20);
    const before = energyPerSecond();
    expect(before).toBeGreaterThan(0);

    S().evolveBuildingAt(at);

    expect(S().grid.tileEvolutionLevels?.['3,3']).toBe(1);
    expect(S().prestige.availableQuantumPoints).toBe(50);
    expect(energyPerSecond() / before).toBeCloseTo(2, 5);
  });

  it('на девятнадцатом — рано, QP на месте', () => {
    setup(19);
    S().evolveBuildingAt(at);
    expect(S().grid.tileEvolutionLevels?.['3,3']).toBeUndefined();
    expect(S().prestige.availableQuantumPoints).toBe(100);
  });
});

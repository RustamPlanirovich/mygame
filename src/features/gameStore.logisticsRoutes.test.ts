/**
 * Маршруты доставки в тике следят за тем, ЧТО стоит на клетках (аудит 12.2026, п. 203).
 *
 * Кэш маршрутов сверял одни координаты. Снос и постройка другого здания на той же клетке между
 * двумя шагами оставляли маршруты прежних зданий: новый завод стоял без сырья при полном складе.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setTuningOverrides } from '../core/tuning/tuning';
import { useGameStore } from './gameStore';

const S = () => useGameStore.getState();

/** Поставить здания на поле (со счётчиками: здание с count = 0 тик пропускает) и насыпать сырьё на базу. */
function place(tiles: Record<string, string>) {
  const placed = Object.values(tiles);
  useGameStore.setState((s) => ({
    grid: { ...s.grid, tiles, buffers: { base: { energy: '500', ore: '100', carbon: '100', ice: '100' } } },
    buildings: s.buildings.map((b) => ({ ...b, count: placed.filter((id) => id === b.id).length })),
  }));
}

const inputOf = (key: string, res: 'ore' | 'carbon' | 'ice') => Number(S().grid.buffers[key]?.[res] ?? 0);

beforeEach(() => {
  setTuningOverrides({});
  S().resetGame();
});
afterEach(() => setTuningOverrides({}));

describe('маршруты доставки в тике', () => {
  it('другой завод на той же клетке получает своё сырьё', () => {
    place({ '3,3': 'generator_mk1', '4,3': 'miner_mk1' });
    S().tick(0.05);
    // Те же две клетки, но на второй теперь плавильня.
    place({ '3,3': 'generator_mk1', '4,3': 'steel_smelter_mk1' });
    S().tick(0.05);
    expect(inputOf('4,3', 'ore')).toBeGreaterThan(0);
    expect(inputOf('4,3', 'carbon')).toBeGreaterThan(0);
  });

  it('рецепт поменяли в редакторе игры — новое сырьё едет сразу', () => {
    place({ '3,3': 'generator_mk1', '4,3': 'steel_smelter_mk1' });
    S().tick(0.05);
    expect(inputOf('4,3', 'ice')).toBe(0);

    setTuningOverrides({ 'building.steel_smelter_mk1.consumption.ice': 0.5 });
    S().tick(0.05);
    expect(inputOf('4,3', 'ice')).toBeGreaterThan(0);
  });
});

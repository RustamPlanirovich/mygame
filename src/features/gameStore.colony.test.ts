/**
 * Построенная космическая колония никогда не в тягость владельцу (аудит 12.2026, п. 106).
 *
 * Выпуск колонии снизили, поэтому важно, чтобы оставшееся доходило целиком: при полном накопителе
 * доля «сколько энергии просит сеть» резала и сталь со спутниками, и колония 10-го уровня давала
 * за минуту столько же, сколько колония первого.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { D } from '../core/math/format';
import type { ResourceType } from '../core/gameTypes';

const S = () => useGameStore.getState();
const total = (res: ResourceType) => Object.values(S().grid.buffers).reduce((sum, buf) => sum + D(buf?.[res] ?? 0).toNumber(), 0);

function colony(level: number, energy: number) {
  S().resetGame();
  useGameStore.setState((s) => ({
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
    combat: { ...s.combat, nextWaveAt: 9e15 },
    buildings: s.buildings.map((b) => ({ ...b, count: b.id === 'space_colony_mk1' || b.id === 'generator_mk1' ? 1 : 0 })),
    grid: {
      ...s.grid,
      deposits: {},
      tiles: { '10,9': 'space_colony_mk1', '11,9': 'generator_mk1' },
      tileLevels: { '10,9': level },
      tileJobs: {},
      buffers: { base: { energy: String(energy) } },
    },
  }));
  for (let i = 0; i < 50; i++) S().tick(0.1);
  return total('steel');
}

beforeEach(() => S().resetGame());

describe('колония на настоящем тике', () => {
  it('ничего не тратит: энергия прибавляется, расхода у сети нет', () => {
    colony(1, 0);
    expect(S().energyProduction.toNumber()).toBeGreaterThan(60);
    expect(S().energyConsumption.toNumber()).toBe(0);
    expect(total('energy')).toBeGreaterThan(200);
  });

  it('при полном накопителе товары идут так же, как при пустом', () => {
    const empty = colony(1, 0);
    const full = colony(1, 500);
    expect(empty).toBeGreaterThan(1.5);
    expect(full).toBeCloseTo(empty, 6);
    expect(total('energy')).toBeCloseTo(500, 6);
  });

  it('уровень множит выпуск и при полном накопителе', () => {
    const first = colony(1, 500);
    expect(first).toBeGreaterThan(1.5);
    expect(colony(3, 500)).toBeCloseTo(first * 3, 3);
  });
});

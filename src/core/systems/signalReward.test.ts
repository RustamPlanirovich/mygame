/** Награда сигнала — от обычного выпуска: полный склад её не обнуляет, действующий буст не умножает (bigplan 77). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import type { GameState } from '../gameTypes';
import { D } from '../math/format';
import { boostIsWasted, grossOutput, ordinaryOutput } from './signalReward';

const S = () => useGameStore.getState();
const set = (patch: (s: GameState) => Partial<GameState>) => useGameStore.setState(patch(S()));

/** Одна шахта на руде и солнечная панель; склад руды — `held` из `max`. */
function mine(held: number, max: number) {
  S().resetGame();
  set((s) => ({
    grid: {
      ...s.grid,
      tiles: { '10,10': 'solar_panel_mk1', '11,10': 'miner_mk1' },
      deposits: { '11,10': 'ore' } as never,
      depositReserves: {},
      tileJobs: {},
      buffers: { base: { energy: '500', ore: String(held) } },
    },
    buildings: s.buildings.map((b) => ({ ...b, count: ['solar_panel_mk1', 'miner_mk1'].includes(b.id) ? 1 : 0 })),
    resources: { ...s.resources, ore: { ...s.resources.ore, amount: D(held), max: D(max) } },
  }));
  for (let i = 0; i < 20; i++) S().tick(0.1);
  set((s) => ({ resources: { ...s.resources, ore: { ...s.resources.ore, amount: D(held), max: D(max) } } }));
}

beforeEach(() => vi.spyOn(Math, 'random').mockReturnValue(0.99));
afterEach(() => vi.restoreAllMocks());

describe('обычный выпуск', () => {
  const grow = (rate: number) =>
    set((s) => ({ resources: { ...s.resources, ore: { ...s.resources.ore, production: D(rate) } } }));

  it('место есть — верим складу, места нет — считаем выпуск шахты, а не ноль', () => {
    mine(0, 1e6);
    grow(0.25);
    expect(ordinaryOutput(S(), 1).ore!.toNumber()).toBe(0.25);
    mine(1000, 1000);
    grow(0);
    expect(ordinaryOutput(S(), 1).ore!.toNumber()).toBeGreaterThan(0.1);
  });

  it('действующий буст в награду не входит', () => {
    mine(0, 1e6);
    grow(0.7);
    expect(ordinaryOutput(S(), 7).ore!.toNumber()).toBeCloseTo(0.1, 6);
  });
});

describe('«Склады полны: почти ничего не прибавит»', () => {
  it('говорим, только когда множить нечего', () => {
    mine(0, 1e6);
    expect(boostIsWasted(S())).toBe(false);
    mine(1000, 1000);
    expect(boostIsWasted(S())).toBe(true);
  });

  it('пустая база — не «склады полны»', () => {
    S().resetGame();
    expect(boostIsWasted(S())).toBe(false);
  });
});

describe('весь выпуск базы (bigplan 80)', () => {
  it('полный склад его не обнуляет, буст — вычитается', () => {
    mine(1000, 1000);
    const full = grossOutput(S(), 1).ore!;
    expect(full).toBeGreaterThan(0.1);
    expect(grossOutput(S(), 4).ore!).toBeCloseTo(full / 4, 9);
  });

  it('съеденное своими заводами — тоже выпуск: прирост склада был бы меньше', () => {
    mine(500, 1e6);
    const alone = grossOutput(S(), 1).ore!;
    set((s) => ({
      grid: { ...s.grid, tiles: { ...s.grid.tiles, '10,11': 'steel_smelter_mk1' }, buffers: { base: { ...s.grid.buffers.base, energy: '500', carbon: '500' } } },
      buildings: s.buildings.map((b) => (b.id === 'steel_smelter_mk1' ? { ...b, count: 1 } : b)),
    }));
    for (let i = 0; i < 20; i++) S().tick(0.1);
    expect(grossOutput(S(), 1).steel!).toBeGreaterThan(0);
    expect(grossOutput(S(), 1).ore!).toBeCloseTo(alone, 1);
  });
});

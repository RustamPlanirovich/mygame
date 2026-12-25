/**
 * Счастье меняет выпуск шахт и заводов на настоящем тике (аудит 12.2026, п. 163).
 *
 * Что было: сценарий и справка обещали множитель ко всему производству, а тик счастье заводам не
 * передавал вовсе.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { D } from '../core/math/format';
import { setTuningOverrides } from '../core/tuning/tuning';
import { resetTickSchedule, useGameStore } from './gameStore';

const S = () => useGameStore.getState();

/** Руда, добытая шахтой, и выработка генератора при таком счастье. */
function mined(happiness: number) {
  S().resetGame();
  resetTickSchedule();
  useGameStore.setState((s) => ({
    grid: {
      ...s.grid,
      tiles: { '1,1': 'generator_mk1', '1,2': 'miner_mk1' },
      deposits: { ...s.grid.deposits, '1,2': 'ore' },
      depositReserves: { ...s.grid.depositReserves, '1,2': { left: '1e9', total: '1e9' } as never },
      buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '100', ore: '0' } },
    },
    buildings: s.buildings.map((b) => ({ ...b, count: ['generator_mk1', 'miner_mk1'].includes(b.id) ? 1 : 0 })),
    culture: { ...s.culture, happiness: { ...s.culture.happiness, current: happiness } },
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
    combat: { ...s.combat, nextWaveAt: Date.now() + 1e12, waveEndsAt: 0 },
  }));
  // Меньше секунды: счастье за это время не сдвинется, а груз ещё лежит в клетке или на складе.
  for (let i = 0; i < 5; i++) {
    vi.advanceTimersByTime(100);
    S().tick(0.1);
  }
  const { buffers } = S().grid;
  return {
    ore: D(buffers.base?.ore ?? 0).add(D(buffers['1,2']?.ore ?? 0)).toNumber(),
    energy: S().energyProduction.toNumber(),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-24T12:00:00Z'));
  setTuningOverrides({});
});

afterEach(() => {
  setTuningOverrides({});
  vi.useRealTimers();
});

describe('счастье и выпуск', () => {
  it('100 — на 10 % больше, 0 — на 10 % меньше, 50 — ровно как раньше', () => {
    const usual = mined(50);
    expect(usual.ore).toBeGreaterThan(0);
    expect(mined(100).ore / usual.ore).toBeCloseTo(1.1, 6);
    expect(mined(0).ore / usual.ore).toBeCloseTo(0.9, 6);
    setTuningOverrides({ 'culture.happiness_production_bonus': 0, 'culture.happiness_production_penalty': 0 });
    expect(mined(100).ore).toBeCloseTo(usual.ore, 9);
  });

  it('достаток видит работающую базу и без единой продажи, а стоящую — нет (bigplan 75)', () => {
    const economy = (credits: number, powered: boolean) => {
      S().resetGame();
      resetTickSchedule();
      const tiles: Record<string, string> = powered ? { '1,1': 'generator_mk1', '1,2': 'miner_mk1' } : {};
      useGameStore.setState((s) => ({
        grid: {
          ...s.grid,
          tiles,
          deposits: { ...s.grid.deposits, '1,2': 'ore' },
          depositReserves: { ...s.grid.depositReserves, '1,2': { left: '1e9', total: '1e9' } as never },
        },
        buildings: s.buildings.map((b) => ({ ...b, count: powered && ['generator_mk1', 'miner_mk1'].includes(b.id) ? 1 : 0 })),
        currency: { ...s.currency, credits: D(credits) },
        randomEvents: { ...s.randomEvents, eventsEnabled: false },
        combat: { ...s.combat, nextWaveAt: Date.now() + 1e12, waveEndsAt: 0 },
      }));
      const run = (seconds: number) => {
        for (let i = 0; i < seconds * 5; i++) {
          vi.advanceTimersByTime(200);
          S().tick(0.2);
        }
        return S().currency.credits.toNumber();
      };
      // Награда за первые постройки приходит сразу; дальше — ни автопродажи, ни ордеров, приход ноль.
      const rewarded = run(5);
      expect(run(10)).toBe(rewarded);
      return S().culture.happiness.factors.filter((f) => f.category === 'economy').map((f) => f.id);
    };
    expect(economy(2_000_000, true)).toEqual(['economy_prosperity']);
    expect(economy(200_000, true)).toEqual(['economy_stable']);
    expect(economy(300, true)).toEqual([]);
    expect(economy(2_000_000, false)).toEqual([]);
    expect(economy(300, false)).toEqual(['economy_poor']);
  });

  it('разгон, экономия и чистая энергия доходят до счастья из самой базы (bigplan 76)', () => {
    const factors = (tiles: Record<string, string>, modes: Record<string, 'overclock' | 'economy'>, disabled: Record<string, boolean> = {}) => {
      S().resetGame();
      resetTickSchedule();
      const count = (id: string) => Object.values(tiles).filter((x) => x === id).length;
      useGameStore.setState((s) => ({
        grid: {
          ...s.grid,
          tiles,
          tileDisabled: disabled,
          tileSettings: Object.fromEntries(Object.entries(modes).map(([key, mode]) => [key, { mode } as never])),
          deposits: { ...s.grid.deposits, '1,2': 'ore', '2,2': 'ore' },
          depositReserves: { ...s.grid.depositReserves, '1,2': { left: '1e9', total: '1e9' } as never, '2,2': { left: '1e9', total: '1e9' } as never },
        },
        buildings: s.buildings.map((b) => ({ ...b, count: count(b.id) })),
        randomEvents: { ...s.randomEvents, eventsEnabled: false },
        combat: { ...s.combat, nextWaveAt: Date.now() + 1e12, waveEndsAt: 0 },
      }));
      for (let i = 0; i < 25; i++) {
        vi.advanceTimersByTime(200);
        S().tick(0.2);
      }
      return S().culture.happiness.factors.filter((f) => f.category === 'work_conditions' || f.id === 'clean_energy').map((f) => [f.id, f.value]);
    };
    const mines = { '1,1': 'generator_mk1', '1,2': 'miner_mk1', '2,2': 'miner_mk1' };
    expect(factors(mines, {})).toEqual([]);
    expect(factors(mines, { '1,2': 'overclock' })).toEqual([['work_overclock', -10]]);
    expect(factors(mines, { '1,2': 'overclock', '2,2': 'economy' })).toEqual([['work_overclock', -10], ['work_economy', 2.5]]);
    // Выключенная шахта в экономии счастья не прибавляет.
    expect(factors(mines, { '2,2': 'economy' }, { '2,2': true })).toEqual([]);
    expect(factors({ ...mines, '1,1': 'solar_panel_mk1' }, {})).toEqual([['clean_energy', 5]]);
  });

  it('энергию счастье не меняет', () => {
    const usual = mined(50).energy;
    expect(usual).toBeGreaterThan(0);
    expect(mined(100).energy).toBeCloseTo(usual, 9);
    expect(mined(0).energy).toBeCloseTo(usual, 9);
  });

  it('множитель культуры идёт за показанным счастьем, а не за целью', () => {
    S().resetGame();
    resetTickSchedule();
    // Гора мусора: цель упала до 25–30, а показанное счастье ползёт к ней по 0,1 в секунду.
    useGameStore.setState((s) => ({
      pollution: { ...s.pollution, wasteAmount: D(950) },
      randomEvents: { ...s.randomEvents, eventsEnabled: false },
      combat: { ...s.combat, nextWaveAt: Date.now() + 1e12, waveEndsAt: 0 },
    }));
    const run = (seconds: number) => {
      for (let i = 0; i < seconds; i++) {
        vi.advanceTimersByTime(1000);
        S().tick(1);
      }
    };
    run(10);
    expect(S().culture.happiness.factors.map((f) => f.id)).toContain('ecology');
    expect(S().culture.happiness.current).toBeGreaterThan(48);
    expect(S().culture.happiness.productivityMultiplier).toBe(1);
    run(140);
    expect(S().culture.happiness.current).toBeLessThan(41);
    expect(S().culture.happiness.productivityMultiplier).toBe(0.85);
  });
});

/**
 * Пойманный сигнал не поднимает пик забега (bigplan 71, Б1).
 *
 * «Производство ×7 на 30 с» попадало в пик целиком: прогноз прыгал с 8 до 14 QP, и ждать сигнала перед
 * престижем было выгоднее, чем строить. Из пика уже вычтено усиление гильдии — временные бусты тоже.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { D } from '../core/math/format';
import type { ActiveBoost } from '../core/gameTypes';
import { resetTickSchedule, useGameStore } from './gameStore';

const S = () => useGameStore.getState();
const NOW = new Date('2026-12-24T12:00:00Z').getTime();

/** Два добытчика на жилах; генераторов с запасом — иначе накопитель сядет посреди буста, и сравнивать нечего. */
const TILES = {
  '1,1': 'generator_mk1', '0,1': 'generator_mk1', '1,0': 'generator_mk1', '0,0': 'generator_mk1',
  '1,2': 'miner_mk1', '2,1': 'miner_mk1',
};
const setUp = () => {
  S().resetGame();
  resetTickSchedule();
  useGameStore.setState((s) => ({
    grid: {
      ...s.grid,
      tiles: { ...TILES },
      deposits: { ...s.grid.deposits, '1,2': 'ore', '2,1': 'ore' },
      depositReserves: {
        ...s.grid.depositReserves,
        '1,2': { left: '1e9', total: '1e9' } as never,
        '2,1': { left: '1e9', total: '1e9' } as never,
      },
      buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '1e6', ore: '0' } },
    },
    buildings: s.buildings.map((b) => ({ ...b, count: Object.values(TILES).filter((id) => id === b.id).length })),
    randomEvents: { ...s.randomEvents, eventsEnabled: false },
    combat: { ...s.combat, nextWaveAt: NOW + 1e12, waveEndsAt: 0 },
  }));
};

const run = (seconds: number, onStep?: () => void) => {
  for (let i = 0; i < seconds * 5; i += 1) {
    vi.advanceTimersByTime(200);
    // Склад не заполняется: иначе заводы встанут, и сравнивать будет нечего.
    useGameStore.setState((s) => ({
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, ore: '0' } } },
    }));
    S().tick(0.2);
    onStep?.();
  }
};
const peak = () => D(S().prestige.runPeakValuePerSec).toNumber();
const produced = () => D(S().stats.lifetimeResourcesProduced?.ore ?? 0).toNumber();
const catchBoost = (multiplier: number, seconds: number) => {
  const now = Date.now();
  const boost: ActiveBoost = { id: 'b', type: 'production_boost', multiplier, startedAt: now, expiresAt: now + seconds * 1000 };
  useGameStore.setState((s) => ({ signalInterception: { ...s.signalInterception, activeBoosts: [boost] } }));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  // Двойная добыча и прочие броски кубика не должны решать исход сравнения.
  vi.spyOn(Math, 'random').mockReturnValue(0.99);
  setUp();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  S().resetGame();
});

describe('временный буст и пик производства', () => {
  it('×7 поднимает выпуск, а пик не прыгает ни в начале буста, ни в конце', { timeout: 30_000 }, () => {
    run(90);
    const steady = peak();
    expect(steady).toBeGreaterThan(0);

    const before = produced();
    catchBoost(7, 30);
    const seen: number[] = [];
    run(30, () => seen.push(peak()));
    // Буст настоящий: добыто в семь раз больше, чем за такие же полминуты без него (руда стоит 2 ₡).
    expect((produced() - before) / ((steady / 2) * 30)).toBeCloseTo(7, 1);
    run(30, () => seen.push(peak()));

    // Каждый шаг, а не только итог: пик не падает, и прыжок на границе остался бы до конца забега.
    for (const value of seen) expect(value / steady).toBeCloseTo(1, 3);
  });

  it('база, запущенная под бустом, получает в пик свою настоящую величину, а не семикратную', { timeout: 30_000 }, () => {
    run(120);
    const honest = peak();
    setUp();
    catchBoost(7, 30);
    run(120, () => expect(peak()).toBeLessThanOrEqual(honest * 1.001));
    expect(peak() / honest).toBeCloseTo(1, 2);
  });
});

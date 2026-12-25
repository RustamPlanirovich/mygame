/**
 * Массовое улучшение берёт ровно столько, сколько взяли бы одиночные (bigplan 73).
 *
 * Это новое действие над деньгами и складом: разойдись оно с кнопкой «+1» хоть в одном числе — выгоднее
 * стало бы жать одну из двух, а возврат за отмену печатал бы разницу.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { D } from '../core/math/format';
import type { GridCoord, ResourceType } from '../core/gameTypes';

const S = () => useGameStore.getState();
const SMELTER = 'steel_smelter_mk1';
const CELLS: GridCoord[] = Array.from({ length: 10 }, (_, i) => ({ x: i, y: 0 }));
const key = (at: GridCoord) => `${at.x},${at.y}`;

function setUp(credits: number) {
  S().resetGame();
  useGameStore.setState((s) => {
    const resources = { ...s.resources };
    const base: Partial<Record<ResourceType, string>> = {};
    for (const res of Object.keys(resources) as ResourceType[]) {
      resources[res] = { ...resources[res], max: D(1e9), amount: D(1e8) };
      base[res] = '100000000';
    }
    return {
      resources,
      currency: { ...s.currency, credits: D(credits) },
      buildings: s.buildings.map((b) => (b.id === SMELTER ? { ...b, count: CELLS.length } : b)),
      grid: {
        ...s.grid,
        tiles: Object.fromEntries(CELLS.map((at) => [key(at), SMELTER])),
        tileLevels: Object.fromEntries(CELLS.map((at, i) => [key(at), 1 + (i % 4)])),
        tileJobs: {},
        buffers: { base },
      },
    };
  });
}

/** Всё, что тронуло улучшение; время старта у работ своё, его не сверяем. */
const snapshot = () => ({
  credits: S().currency.credits.toString(),
  base: S().grid.buffers.base,
  shown: Object.fromEntries(Object.entries(S().resources).map(([res, r]) => [res, r.amount.toString()])),
  jobs: Object.fromEntries(
    Object.entries(S().grid.tileJobs ?? {}).map(([k, { startedAt: _startedAt, ...job }]) => [k, job]),
  ),
  manual: S().stats.mastery.manualUpgrades,
});

describe('улучшить десять зданий сразу', () => {
  beforeEach(() => setUp(1e8));

  it('списывает и ставит то же, что десять одиночных', () => {
    for (const at of CELLS) S().upgradeBuildingAt(at);
    const single = snapshot();
    setUp(1e8);
    S().upgradeBuildingsAt(CELLS, 1);
    const bulk = snapshot();

    expect(Object.keys(bulk.jobs)).toHaveLength(10);
    expect(bulk.jobs).toEqual(single.jobs);
    expect(bulk.manual).toBe(single.manual);
    expect(Number(bulk.credits)).toBeCloseTo(Number(single.credits), 3);
    expect(Number(bulk.credits)).toBeLessThan(1e8);
    for (const res of Object.keys(single.base) as ResourceType[]) {
      expect(Number(bulk.base[res]), res).toBeCloseTo(Number(single.base[res]), 3);
      expect(Number(bulk.shown[res]), res).toBeCloseTo(Number(single.shown[res]), 3);
    }
  });

  it('денег на семь — улучшаются семь, и в минус касса не уходит', () => {
    S().upgradeBuildingsAt(CELLS, 1);
    const prices = Object.values(S().grid.tileJobs ?? {}).map((job) => Number(job.paidCredits)).sort((a, b) => a - b);
    expect(prices[0]).toBeGreaterThan(0);
    const seven = prices.slice(0, 7).reduce((a, b) => a + b, 0);

    setUp(seven + 0.001);
    S().upgradeBuildingsAt(CELLS, 1);
    expect(Object.keys(S().grid.tileJobs ?? {})).toHaveLength(7);
    expect(S().currency.credits.toNumber()).toBeGreaterThanOrEqual(0);
    expect(S().currency.credits.toNumber()).toBeLessThan(prices[0]);
  });

  it('отмена всех работ возвращает всё до копейки, повторное нажатие второй раз не берёт', () => {
    const before = snapshot();
    S().upgradeBuildingsAt(CELLS, 5);
    const after = snapshot();
    S().upgradeBuildingsAt(CELLS, 5);
    expect(snapshot()).toEqual(after);
    // Мастерство Разгона считает улучшенные здания: «+5» на десяти — десять, а повторное нажатие впустую — ничего (bigplan 77).
    expect(after.manual).toBe(before.manual + CELLS.length);
    for (const at of CELLS) S().cancelTileJob(at);
    expect(S().currency.credits.toNumber()).toBeCloseTo(1e8, 3);
    for (const res of Object.keys(before.base) as ResourceType[]) {
      expect(Number(S().grid.buffers.base[res]), res).toBeCloseTo(Number(before.base[res]), 3);
    }
  });
});

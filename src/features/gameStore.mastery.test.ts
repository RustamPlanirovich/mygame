/**
 * Счётчики мастерства растут от настоящих действий стора (Scens/19, этап 5) — иначе замок
 * подпрограмм никогда не откроется, и панель «Автоматика» останется списком закрытых карточек.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { getBasePos } from '../core/systems/baseGrid';
import { D } from '../core/math/format';

const S = () => useGameStore.getState();
const key = (x: number, y: number) => `${x},${y}`;
const place = (id: string, x: number, y: number) => {
  S().selectBuild(null);
  S().selectBuild(id);
  S().placeSelectedBuildAt({ x, y });
};

function oreAndFree() {
  const g = S().grid;
  const b = getBasePos(g);
  const ore = Object.entries(g.deposits ?? {})
    .filter(([, d]) => d === 'ore')
    .map(([k]) => k.split(',').map(Number) as [number, number])
    .sort((p, q) => Math.abs(p[0] - b.x) + Math.abs(p[1] - b.y) - Math.abs(q[0] - b.x) - Math.abs(q[1] - b.y))[0];
  const free = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < g.width && y < g.height && !(x === b.x && y === b.y) && !g.tiles[key(x, y)] && !g.deposits?.[key(x, y)];
  let spot: [number, number] | null = null;
  for (let dx = -2; dx <= 2 && !spot; dx++) for (let dy = -2; dy <= 2 && !spot; dy++) if ((dx || dy) && free(ore[0] + dx, ore[1] + dy)) spot = [ore[0] + dx, ore[1] + dy];
  return { ore, spot: spot! };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-29T12:00:00Z'));
  S().resetGame();
  useGameStore.setState((s) => ({
    currency: { ...s.currency, credits: D(50_000), researchPoints: D(1000) },
    resources: { ...s.resources, energy: { ...s.resources.energy, amount: D(500) } },
    grid: { ...s.grid, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '500' } } },
  }));
});

describe('счётчики мастерства', () => {
  it('генератор — здание, майнер — здание и добытчик', () => {
    const { ore, spot } = oreAndFree();
    place('generator_mk1', spot[0], spot[1]);
    expect(S().stats.mastery).toMatchObject({ buildingsPlaced: 1, minersPlaced: 0 });
    place('miner_mk1', ore[0], ore[1]);
    expect(S().stats.mastery).toMatchObject({ buildingsPlaced: 2, minersPlaced: 1 });
  });

  it('исследование считается, повторный отказ — нет', () => {
    S().researchTechnology('basic_processing');
    expect(S().stats.mastery.technologiesResearched).toBe(1);
    S().researchTechnology('basic_processing'); // уже исследована — отказ
    expect(S().stats.mastery.technologiesResearched).toBe(1);
  });

  it('улучшение считается, когда стройка на клетке закончена', () => {
    const { spot } = oreAndFree();
    place('generator_mk1', spot[0], spot[1]);
    // Постановка — это стройка; улучшение занятой клетки отказывает и не считается.
    S().upgradeBuildingAt({ x: spot[0], y: spot[1] });
    expect(S().stats.mastery.manualUpgrades).toBe(0);
    for (let i = 0; i < 600; i++) {
      vi.advanceTimersByTime(100);
      S().tick(0.1);
    }
    S().upgradeBuildingAt({ x: spot[0], y: spot[1] });
    expect(S().stats.mastery.manualUpgrades).toBe(1);
  });

  it('«+5» и «МАКС» — тоже улучшения руками, по одному на здание (bigplan 77)', () => {
    const { spot } = oreAndFree();
    const finish = () => {
      for (let i = 0; i < 1200; i++) {
        vi.advanceTimersByTime(100);
        S().tick(0.1);
      }
    };
    const rich = () =>
      useGameStore.setState((s) => {
        const base = { ...s.grid.buffers.base };
        for (const id of Object.keys(s.resources)) base[id as keyof typeof base] = '1000000';
        return { currency: { ...s.currency, credits: D(1e9) }, grid: { ...s.grid, buffers: { ...s.grid.buffers, base } } };
      });
    place('generator_mk1', spot[0], spot[1]);
    finish();
    rich();
    S().upgradeBuildingsAt([{ x: spot[0], y: spot[1] }], 5);
    expect(S().stats.mastery.manualUpgrades).toBe(1);
    finish();
    rich();
    S().maxUpgradeBuildingAt({ x: spot[0], y: spot[1] });
    expect(S().stats.mastery.manualUpgrades).toBe(2);
  });

  it('снос считает клетки', () => {
    const { spot } = oreAndFree();
    place('generator_mk1', spot[0], spot[1]);
    S().removeBuildingAt({ x: spot[0], y: spot[1] });
    expect(S().stats.mastery.manualDemolitions).toBe(1);
  });
});

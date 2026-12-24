/** Карта и каталог ставят здание одной дорогой: предупреждают и слушаются отказа (bigplan 71, А5). */
import { beforeEach, describe, expect, it } from 'vitest';
import { D } from '../core/math/format';
import type { ResourceType } from '../core/gameTypes';
import { useGameStore } from './gameStore';
import { cancelPlacement, confirmPlacement, dropBuilding, requestPlacement } from './placement';
import { useUiStore } from './uiStore';

const S = () => useGameStore.getState();
const asked = () => useUiStore.getState().pendingPlacement;
const FAR = { x: 0, y: 0 };
const SMELTER = 'steel_smelter_mk1';

const fund = (money: number) =>
  useGameStore.setState((s) => {
    const base = Object.fromEntries(Object.keys(s.resources).map((r) => [r, s.resources[r as ResourceType].max.toString()]));
    const resources = Object.fromEntries(
      Object.entries(s.resources).map(([r, v]) => [r, { ...v, amount: v.max }]),
    ) as typeof s.resources;
    return { resources, grid: { ...s.grid, buffers: { base } }, currency: { ...s.currency, credits: D(money) } };
  });

beforeEach(() => {
  S().resetGame();
  useUiStore.getState().setPendingPlacement(null);
  fund(1e9);
});

describe('поставить здание', () => {
  it('вне энергосети сначала спрашивает; согласие ставит', () => {
    S().selectBuild(SMELTER);
    requestPlacement(FAR);
    expect(asked()).toEqual(FAR);
    expect(S().grid.tiles['0,0']).toBeUndefined();
    confirmPlacement();
    expect(S().grid.tiles['0,0']).toBe(SMELTER);
    expect(asked()).toBeNull();
  });

  it('отказ снимает клетку, но здание остаётся в руке', () => {
    S().selectTile(FAR);
    S().selectBuild(SMELTER);
    requestPlacement(FAR);
    cancelPlacement();
    expect(S().grid.selected).toBeNull();
    expect(S().grid.selectedBuildId).toBe(SMELTER);
    expect(Object.keys(S().grid.tiles)).toHaveLength(0);
  });

  it('о чём предупреждать нечего — ставит сразу', () => {
    S().selectBuild('generator_mk1');
    requestPlacement(FAR);
    expect(asked()).toBeNull();
    expect(S().grid.tiles['0,0']).toBe('generator_mk1');
  });

  it('не по карману — не спрашивает, а называет причину', () => {
    fund(0);
    S().selectBuild(SMELTER);
    requestPlacement(FAR);
    expect(asked()).toBeNull();
    expect(S().galaxies.notifications[0].message).toContain('Не хватает кредитов');
  });

  it('рука освобождается и на платформе; пустая рука отвечает false', () => {
    expect(dropBuilding()).toBe(false);
    S().selectBuild(SMELTER);
    expect(dropBuilding()).toBe(true);
    expect(S().grid.selectedBuildId).toBeNull();
    // Платформа открывается вместе с её обороной (bigplan 58); цена чертежей здесь ни при чём.
    useGameStore.setState((s) => ({
      meta: { ...s.meta, qubits: D(1e8) },
      research: { ...s.research, technologies: { ...s.research.technologies, defense_systems: true } },
      currency: { ...s.currency, influence: D(1e9) },
    }));
    S().createPlatform(S().galaxies.currentGalaxyId, 'Первая');
    S().setActivePlatform(S().galaxies.platforms[0].id);
    S().selectBuild(SMELTER);
    expect(S().galaxies.platforms[0].grid.selectedBuildId).toBe(SMELTER);
    expect(dropBuilding()).toBe(true);
    expect(S().galaxies.platforms[0].grid.selectedBuildId).toBeNull();
  });
});

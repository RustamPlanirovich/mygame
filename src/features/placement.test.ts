/** Карта и каталог ставят здание одной дорогой: предупреждают и слушаются отказа (bigplan 71, А5). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { D } from '../core/math/format';
import type { ResourceType } from '../core/gameTypes';
import { useGameStore } from './gameStore';
import { cancelPlacement, confirmPlacement, dropBuilding, placeFromCatalog, requestPlacement, takeBuilding } from './placement';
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

/** Ширина окна: телефон или компьютер. Без окна (node) «на весь экран» не спросить. */
const screen = (phone: boolean) => vi.stubGlobal('window', { matchMedia: () => ({ matches: phone }) });

describe('здание в руке', () => {
  beforeEach(() => screen(false));
  afterEach(() => {
    vi.unstubAllGlobals();
    useUiStore.getState().close();
    useUiStore.getState().clearSelectedTiles();
  });

  it('после постройки остаётся в руке, а клетка отпускается: второе ставят одним нажатием', () => {
    S().selectTile(FAR);
    placeFromCatalog('generator_mk1', FAR);
    expect(S().grid.tiles['0,0']).toBe('generator_mk1');
    expect(S().grid.selectedBuildId).toBe('generator_mk1');
    expect(S().grid.selected).toBeNull();
    requestPlacement({ x: 0, y: 1 });
    expect(S().grid.tiles['0,1']).toBe('generator_mk1');
  });

  it('каталог спрашивает о том же, о чём карта', () => {
    S().selectTile(FAR);
    placeFromCatalog(SMELTER, FAR);
    expect(asked()).toEqual(FAR);
    expect(S().grid.tiles['0,0']).toBeUndefined();
  });

  it('не хватило денег — клетку отпускаем: иначе следующее нажатие построило бы на ней', () => {
    fund(0);
    S().selectTile(FAR);
    placeFromCatalog('generator_mk1', FAR);
    expect(S().grid.tiles['0,0']).toBeUndefined();
    expect(S().grid.selected).toBeNull();
  });

  it('«Взять» ничего не строит и не тратит, снимает выделение и клетку', () => {
    S().selectTile(FAR);
    useUiStore.getState().addSelectedTiles(['3,3']);
    const before = S().currency.credits.toString();
    takeBuilding('generator_mk1');
    expect(S().grid.selectedBuildId).toBe('generator_mk1');
    expect(Object.keys(S().grid.tiles)).toHaveLength(0);
    expect(S().currency.credits.toString()).toBe(before);
    expect(S().grid.selected).toBeNull();
    expect(useUiStore.getState().selectedTiles).toHaveLength(0);
  });

  it('на телефоне «Взять» убирает каталог с поля, на компьютере — оставляет', () => {
    useUiStore.getState().open('build');
    takeBuilding('generator_mk1');
    expect(useUiStore.getState().section).toBe('build');
    screen(true);
    takeBuilding('generator_mk1');
    expect(useUiStore.getState().section).toBeNull();
  });
});

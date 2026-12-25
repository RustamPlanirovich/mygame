/** Карта и каталог ставят здание одной дорогой: предупреждают и слушаются отказа (bigplan 71, А5). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { D } from '../core/math/format';
import type { DepositType, ResourceType } from '../core/gameTypes';
import { useGameStore } from './gameStore';
import {
  cancelPlacement,
  confirmPlacement,
  dropBuilding,
  emptyHand,
  leaveHandFor,
  placeFromCatalog,
  placementCheckAt,
  requestPlacement,
  takeBuilding,
  takeGeneratorFirst,
} from './placement';
import { showDepositTile } from './mapNavigation';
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

/** Свои жилы: в новой партии раскладка случайная. */
const veins = (deposits: Record<string, DepositType>) =>
  useGameStore.setState((s) => ({ grid: { ...s.grid, deposits, depositReserves: {} } }));

beforeEach(() => {
  S().resetGame();
  useUiStore.getState().setPendingPlacement(null);
  fund(1e9);
  // Поле новой партии случайное: жила в углу — и игра законно переспрашивала, а тест изредка падал (bigplan 79).
  veins({});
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

/** Шаги сценария, которые уже позади. */
const passed = (...completedIds: string[]) => useGameStore.setState((s) => ({ scenario: { ...s.scenario, completedIds } }));

describe('здание в руке', () => {
  beforeEach(() => screen(false));
  afterEach(() => {
    vi.unstubAllGlobals();
    useUiStore.getState().close();
    useUiStore.getState().clearSelectedTiles();
  });

  it('после постройки остаётся в руке, а клетка отпускается: второе ставят одним нажатием', () => {
    passed('energy');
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

describe('рука освобождается сама (bigplan 77)', () => {
  beforeEach(() => screen(false));
  afterEach(() => {
    vi.unstubAllGlobals();
    useUiStore.getState().close();
  });

  it('постройка закрыла шаг цели — рука пуста; не закрыла — здание осталось', () => {
    veins({});
    S().selectBuild('generator_mk1');
    requestPlacement(FAR);
    expect(S().grid.tiles['0,0']).toBe('generator_mk1');
    expect(S().grid.selectedBuildId).toBeNull();

    passed('energy');
    S().selectBuild('generator_mk1');
    requestPlacement({ x: 0, y: 1 });
    expect(S().grid.tiles['0,1']).toBe('generator_mk1');
    expect(S().grid.selectedBuildId).toBe('generator_mk1');
  });

  it('ушли в другой раздел — убираем; каталог и карточка здания руке не мешают', () => {
    S().selectBuild(SMELTER);
    S().selectTile(FAR);
    for (const stays of [null, 'build', 'inspector'] as const) leaveHandFor(stays);
    expect(S().grid.selectedBuildId).toBe(SMELTER);
    leaveHandFor('research');
    expect(S().grid.selectedBuildId).toBeNull();
  });

  it('список «Здания» — уже другой раздел: рука пустеет', () => {
    S().selectBuild(SMELTER);
    S().selectTile(null);
    leaveHandFor('inspector');
    expect(S().grid.selectedBuildId).toBeNull();
  });

  it('пришли на другое поле — забытое там здание из руки убрано', () => {
    S().selectBuild(SMELTER);
    useUiStore.getState().setPendingPlacement(FAR);
    emptyHand();
    expect(S().grid.selectedBuildId).toBeNull();
    expect(asked()).toBeNull();
  });

  it('«Показать где» ведёт к жиле: генератор убирает, добытчик этой жилы оставляет', () => {
    veins({ '3,3': 'ore' });
    S().selectBuild('generator_mk1');
    expect(showDepositTile('ore')).toBe(true);
    expect(S().grid.selectedBuildId).toBeNull();
    S().selectBuild('miner_mk1');
    showDepositTile('ore');
    expect(S().grid.selectedBuildId).toBe('miner_mk1');
  });
});

describe('жила под зданием (bigplan 77)', () => {
  it('здание без жилы на свободную жилу — вопрос; добытчика не спрашивает', () => {
    veins({ '0,0': 'ore' });
    S().selectBuild('generator_mk1');
    requestPlacement(FAR);
    expect(asked()).toEqual(FAR);
    expect(placementCheckAt(FAR)?.check.quality).toBe('vein');
    expect(S().grid.tiles['0,0']).toBeUndefined();
    confirmPlacement();
    expect(S().grid.tiles['0,0']).toBe('generator_mk1');

    veins({ '0,1': 'ore' });
    S().selectBuild('miner_mk1');
    requestPlacement({ x: 0, y: 1 });
    expect(S().grid.tiles['0,1']).toBe('miner_mk1');
  });

  it('выработанную жилу закрывать не жалко; без тока главное — ток', () => {
    veins({ '0,0': 'ore' });
    useGameStore.setState((s) => ({ grid: { ...s.grid, depositReserves: { '0,0': { left: '0', total: '10' } } } }));
    S().selectBuild('generator_mk1');
    requestPlacement(FAR);
    expect(asked()).toBeNull();

    veins({ '9,9': 'ore' });
    S().selectBuild(SMELTER);
    expect(placementCheckAt({ x: 9, y: 9 })?.check.quality).toBe('unpowered');
    expect(placementCheckAt({ x: 9, y: 9 })?.check.warnings.map((w) => w.message).join(' ')).toContain('жилу «Руда»');
  });
});

describe('«Сначала поставить генератор» (bigplan 77)', () => {
  beforeEach(() => {
    screen(false);
    passed('energy', 'mining', 'chains');
    veins({});
  });
  afterEach(() => vi.unstubAllGlobals());

  const start = () => {
    S().selectBuild(SMELTER);
    requestPlacement({ x: 5, y: 5 });
    takeGeneratorFirst();
  };

  it('генератор достал до клетки — отложенное здание снова в руке, клетка показана', () => {
    start();
    expect(S().grid.selectedBuildId).toBe('generator_mk1');
    expect(asked()).toBeNull();
    requestPlacement({ x: 5, y: 7 });
    expect(S().grid.selectedBuildId).toBe(SMELTER);
    expect(useUiStore.getState().mapHint).toMatchObject({ x: 5, y: 5 });
    requestPlacement({ x: 5, y: 5 });
    expect(asked()).toBeNull();
    expect(S().grid.tiles['5,5']).toBe(SMELTER);
  });

  it('не достал — ждём следующего; взяли другое или бросили — забыли', () => {
    start();
    requestPlacement({ x: 0, y: 0 });
    expect(S().grid.selectedBuildId).toBe('generator_mk1');
    expect(useUiStore.getState().handReturn).toEqual({ buildingId: SMELTER, x: 5, y: 5 });
    takeBuilding('generator_mk1');
    expect(useUiStore.getState().handReturn).toBeNull();
    start();
    dropBuilding();
    expect(useUiStore.getState().handReturn).toBeNull();
  });
});

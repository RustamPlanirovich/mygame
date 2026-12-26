/** Перестановка здания (bigplan 80): переезжает всё, что оно нажило, платят четверть постройки, а лазейки закрыты. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DepositType, GridState, ResourceType } from '../core/gameTypes';
import { D } from '../core/math/format';
import { demolitionCostOf, movePriceAt, useGameStore } from './gameStore';
import {
  cancelPlacement, confirmPlacement, dropBuilding, movingFrom, placementCheckAt, requestPlacement, takeBuilding, takeGeneratorFirst, takeToMove,
} from './placement';
import { useUiStore } from './uiStore';

const S = () => useGameStore.getState();
const UI = () => useUiStore.getState();
const SMELTER = 'steel_smelter_mk1';
const GENERATOR = 'generator_mk1';
const A = { x: 5, y: 5 };
const B = { x: 7, y: 6 };

const field = (patch: Partial<GridState>) => useGameStore.setState((s) => ({ grid: { ...s.grid, ...patch } }));
const counts = (of: Record<string, number>) =>
  useGameStore.setState((s) => ({ buildings: s.buildings.map((b) => ({ ...b, count: of[b.id] ?? 0 })) }));
const fund = (credits: number, share = 1) =>
  useGameStore.setState((s) => {
    const held = (r: ResourceType) => s.resources[r].max.mul(share);
    const ids = Object.keys(s.resources) as ResourceType[];
    return {
      resources: Object.fromEntries(ids.map((r) => [r, { ...s.resources[r], amount: held(r) }])) as typeof s.resources,
      grid: { ...s.grid, buffers: { ...s.grid.buffers, base: Object.fromEntries(ids.map((r) => [r, held(r).toString()])) } },
      currency: { ...s.currency, credits: D(credits) },
    };
  });

beforeEach(() => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
  S().resetGame();
  UI().setPendingPlacement(null);
  UI().setMoving(null);
  UI().setHandReturn(null);
  // Плавильня десятого уровня с настройками и генератор, от которого она работает.
  field({
    tiles: { '5,5': SMELTER, '6,6': GENERATOR },
    tileLevels: { '5,5': 10, '6,6': 1 },
    tileEvolutionLevels: { '5,5': 2, '6,6': 0 },
    tileSettings: { '5,5': { tileKey: '5,5', buildingId: SMELTER, mode: 'overclock' } as never },
    tilePaidCredits: { '5,5': '800' },
    tileUpgradeCredits: { '5,5': '9000' },
    tileJobs: {},
    tileDisabled: {},
    deposits: {},
    depositReserves: {},
    buffers: { '5,5': { steel: '7' } },
  });
  counts({ [SMELTER]: 1, [GENERATOR]: 1 });
  fund(1e6);
  return () => vi.unstubAllGlobals();
});

describe('переезд', () => {
  it('уровень, эволюция, настройки, уплаченное и буфер — на новой клетке, на старой не осталось ничего', () => {
    expect(S().moveBuilding(A, B)).toBeNull();
    const { grid } = S();
    expect(grid.tiles).toEqual({ '7,6': SMELTER, '6,6': GENERATOR });
    expect(grid.tileLevels).toEqual({ '7,6': 10, '6,6': 1 });
    expect(grid.tileEvolutionLevels).toEqual({ '7,6': 2, '6,6': 0 });
    expect(grid.tileSettings).toEqual({ '7,6': { tileKey: '7,6', buildingId: SMELTER, mode: 'overclock' } });
    expect(grid.tilePaidCredits).toEqual({ '7,6': '800' });
    expect(grid.tileUpgradeCredits).toEqual({ '7,6': '9000' });
    expect(grid.buffers['7,6']).toEqual({ steel: '7' });
    expect(JSON.stringify({ ...grid, buffers: Object.keys(grid.buffers) })).not.toContain('5,5');
  });

  it('стоит четверть постройки и четверть уплаченных кредитов; число зданий и счёт построек прежние', () => {
    const before = S();
    const cost = demolitionCostOf({ ...before.buildings.find((b) => b.id === SMELTER)!, count: 0 });
    S().moveBuilding(A, B);
    for (const [r, n] of Object.entries(cost)) {
      const spent = before.resources[r as ResourceType].amount.sub(S().resources[r as ResourceType].amount);
      expect(spent.toNumber()).toBe(Math.ceil(n!.toNumber() * 0.25));
    }
    expect(before.currency.credits.sub(S().currency.credits).toNumber()).toBe(200);
    expect(S().buildings.map((b) => b.count)).toEqual(before.buildings.map((b) => b.count));
    expect(S().stats).toEqual(before.stats);
  });

  it('не дороже, чем снести и построить заново, даже у здания первого уровня', () => {
    field({ tileLevels: { '5,5': 1 }, tileUpgradeCredits: {} });
    const start = S();
    S().moveBuilding(A, B);
    const moved = S();
    useGameStore.setState(start);
    S().removeBuildingAt(A);
    S().selectBuild(SMELTER);
    expect(S().placeSelectedBuildAt(B)).toBeNull();
    expect(moved.currency.credits.gte(S().currency.credits)).toBe(true);
    for (const r of ['ore', 'carbon'] as const) expect(moved.resources[r].amount.gte(S().resources[r].amount)).toBe(true);
  });

  it('здание, поставленное до платы кредитами, переезжает без них', () => {
    field({ tilePaidCredits: {} });
    expect(movePriceAt(S(), A)!.price.credits).toBeUndefined();
  });
});

describe('отказы: ничего не списано, здание на месте', () => {
  const refused = (from: typeof A, to: typeof A, why: RegExp) => {
    const before = S();
    expect(S().moveBuilding(from, to)).toMatch(why);
    expect(S().grid).toEqual(before.grid);
    expect(S().currency).toEqual(before.currency);
  };

  it('занятая клетка, база, край поля, своя же клетка', () => {
    refused(A, { x: 6, y: 6 }, /уже занята/);
    refused(A, A, /уже занята/);
    refused(A, { x: -1, y: 0 }, /за пределами/);
    refused({ x: 1, y: 1 }, B, /ничего не стоит/);
  });

  it('не хватает на цену', () => {
    fund(1e6, 0);
    refused(A, B, /Не хватает на складе базы/);
    fund(0);
    refused(A, B, /Не хватает кредитов/);
  });

  it('шахту — нельзя, даже на такую же жилу: иначе жилы перестали бы кончаться', () => {
    field({ tiles: { '5,5': 'miner_mk1' }, deposits: { '5,5': 'ore', '7,6': 'ore' } as Record<string, DepositType> });
    refused(A, B, /держится за свою жилу/);
  });

  it('пока на клетке стройка или улучшение — нельзя', () => {
    field({ tileJobs: { '5,5': { kind: 'upgrade', buildingId: SMELTER, startedAt: Date.now(), duration: 1e6 } as never } });
    refused(A, B, /идёт работа/);
  });
});

describe('рука', () => {
  it('«Переставить» берёт в руку; нажатие ставит, и рука пуста', () => {
    takeToMove(A);
    expect(S().grid.selectedBuildId).toBe(SMELTER);
    expect(movingFrom()).toEqual(A);
    expect(S().grid.tiles['5,5']).toBe(SMELTER);
    requestPlacement(B);
    expect(S().grid.tiles).toEqual({ '7,6': SMELTER, '6,6': GENERATOR });
    expect(S().grid.selectedBuildId).toBeNull();
    expect(UI().moving).toBeNull();
    expect(UI().mapHint).toMatchObject({ ...B, building: true });
  });

  it('передумал — ничего не изменилось; то же здание из каталога — уже новое', () => {
    takeToMove(A);
    dropBuilding();
    expect(movingFrom()).toBeNull();
    takeToMove(A);
    takeBuilding(SMELTER);
    expect(movingFrom()).toBeNull();
    requestPlacement(B);
    expect(S().grid.tiles).toMatchObject({ '5,5': SMELTER, '7,6': SMELTER });
  });

  it('здание тем временем снесли — даром новое не построить', () => {
    takeToMove(A);
    S().removeBuildingAt(A);
    expect(movingFrom()).toBeNull();
  });

  it('вне сети — спрашивает; отказ оставляет в руке, согласие переставляет', () => {
    const far = { x: 0, y: 0 };
    takeToMove(A);
    requestPlacement(far);
    expect(UI().pendingPlacement).toEqual(far);
    expect(placementCheckAt(far)).toMatchObject({ moving: true, check: { quality: 'unpowered' } });
    cancelPlacement();
    expect(movingFrom()).toEqual(A);
    requestPlacement(far);
    confirmPlacement();
    expect(S().grid.tiles['0,0']).toBe(SMELTER);
    expect(S().grid.tiles['5,5']).toBeUndefined();
  });

  it('«Сначала поставить генератор» возвращает в руку то же здание, а не новое', () => {
    takeToMove(A);
    requestPlacement({ x: 0, y: 0 });
    takeGeneratorFirst();
    expect(S().grid.selectedBuildId).toBe(GENERATOR);
    requestPlacement({ x: 1, y: 1 });
    expect(S().grid.selectedBuildId).toBe(SMELTER);
    expect(movingFrom()).toEqual(A);
    requestPlacement({ x: 0, y: 0 });
    expect(Object.values(S().grid.tiles).filter((id) => id === SMELTER)).toHaveLength(1);
  });

  it('станция уезжает — сказано, сколько зданий погаснет; рядом — молча', () => {
    const G = { x: 6, y: 6 };
    takeToMove(G);
    requestPlacement({ x: 0, y: 0 });
    expect(placementCheckAt({ x: 0, y: 0 })!.check).toMatchObject({ quality: 'cutoff' });
    expect(placementCheckAt({ x: 0, y: 0 })!.check.warnings[0].message).toMatch(/^Без энергии останется 1 здание/);
    cancelPlacement();
    requestPlacement(B);
    expect(UI().pendingPlacement).toBeNull();
    expect(S().grid.tiles['7,6']).toBe(GENERATOR);
  });
});

it('на платформе — своя сетка: база не тронута, платит база', () => {
  const grid = { ...S().grid, width: 12, height: 12, basePos: null, tiles: { '2,2': SMELTER }, tileLevels: { '2,2': 3 }, tileSettings: {}, tilePaidCredits: {}, tileUpgradeCredits: {}, tileEvolutionLevels: {}, buffers: { '2,2': { ore: '4' } } };
  useGameStore.setState((s) => ({ galaxies: { ...s.galaxies, platforms: [{ id: 'p1', name: 'Маяк', grid } as never], activePlatformId: 'p1' } }));
  const base = S().grid;
  expect(S().moveBuilding({ x: 2, y: 2 }, { x: 3, y: 3 })).toBeNull();
  const platform = S().galaxies.platforms[0].grid;
  expect(platform.tiles).toEqual({ '3,3': SMELTER });
  expect(platform.tileLevels).toEqual({ '3,3': 3 });
  expect(platform.buffers).toEqual({ '3,3': { ore: '4' } });
  expect(S().grid.tiles).toBe(base.tiles);
  expect(D(S().grid.buffers.base.ore!).lt(base.buffers.base.ore!)).toBe(true);
});

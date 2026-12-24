/**
 * Правки администратора доходят до ИДУЩЕЙ игры (core/tuning, редактор параметров).
 *
 * Закреплено то, что ломается молча:
 *  - правка каталога пересобирает state.buildings, но счётчики и прочие поля состояния
 *    остаются — иначе SSE-правка цены обнуляла бы игроку прогрессию цен;
 *  - тик считает по НОВЫМ определениям сразу, хотя клетки не менялись: кэш множителей
 *    близости хранит копии зданий и сбрасывается только по ссылке на клетки, и без явной
 *    инвалидации база жила бы по старой выработке до первой постройки;
 *  - новая партия, разбор сейва и лимиты складов берут значения с правками.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setTuningOverrides } from '../core/tuning/tuning';
import { calculateCost, useGameStore } from './gameStore';
import { getTunedBuildingCatalog } from '../core/constants/buildings';
import { loadSavePayload } from './gameSave';

const S = () => useGameStore.getState();
const building = (id: string) => S().buildings.find((b) => b.id === id)!;

const place = (tiles: Record<string, string>) =>
  useGameStore.setState((s) => {
    const counts: Record<string, number> = {};
    for (const id of Object.values(tiles)) counts[id] = (counts[id] ?? 0) + 1;
    return {
      grid: { ...s.grid, tiles, buffers: { ...s.grid.buffers, base: { ...s.grid.buffers.base, energy: '500' } } },
      buildings: s.buildings.map((b) => ({ ...b, count: counts[b.id] ?? 0 })),
    };
  });

beforeEach(() => {
  setTuningOverrides({});
  S().resetGame();
});

afterEach(() => {
  setTuningOverrides({});
});

describe('правка каталога посреди игры', () => {
  it('цена меняется, счётчик и уровень здания остаются', () => {
    useGameStore.setState((s) => ({
      buildings: s.buildings.map((b) => (b.id === 'miner_mk1' ? { ...b, count: 4, level: 3 } : b)),
    }));
    const untouchedBefore = building('ice_extractor_mk1');

    setTuningOverrides({ 'building.miner_mk1.baseCost.energy': 77 });

    const miner = building('miner_mk1');
    expect(miner.baseCost.energy?.toNumber()).toBe(77);
    expect(miner.count).toBe(4);
    expect(miner.level).toBe(3);
    // Цена следующей копии считается от правки и от сохранённого счётчика.
    expect(calculateCost(miner, 1).energy?.toNumber()).toBeCloseTo(77 * Math.pow(1.15, 4), 6);
    // Здание без правок — тот же объект: подписчики на него не будятся.
    expect(building('ice_extractor_mk1')).toBe(untouchedBefore);
  });

  it('снятие правки возвращает значения из кода, счётчик не теряется', () => {
    useGameStore.setState((s) => ({
      buildings: s.buildings.map((b) => (b.id === 'miner_mk1' ? { ...b, count: 2 } : b)),
    }));
    setTuningOverrides({ 'building.miner_mk1.baseCost.energy': 77 });
    setTuningOverrides({});
    const miner = building('miner_mk1');
    expect(miner.baseCost.energy?.toNumber()).toBe(100);
    expect(miner.count).toBe(2);
  });

  it('тик считает энергию по новым определениям, хотя клетки не менялись', () => {
    place({ '1,1': 'generator_mk1', '2,1': 'miner_mk1' });
    // Шахта — на руде: не на своей жиле она стоит и энергии не просит (аудит 12.2026, п. 56).
    useGameStore.setState((s) => ({ grid: { ...s.grid, deposits: { ...s.grid.deposits, '2,1': 'ore' } } }));
    S().tick(1);
    const before = S().energyConsumption.toNumber();
    expect(before).toBeGreaterThan(0);

    setTuningOverrides({ 'building.miner_mk1.energyConsumption': 3.6 });
    S().tick(1);
    expect(S().energyConsumption.toNumber()).toBeCloseTo(before * 2, 6);
  });

  it('новая партия берёт каталог и стартовые кредиты с правками', () => {
    setTuningOverrides({ 'building.miner_mk1.creditCost': 999, 'start.credits': 5000 });
    S().resetGame();
    expect(building('miner_mk1').creditCost?.toNumber()).toBe(999);
    expect(S().currency.credits.toNumber()).toBe(5000);
  });

  it('разбор сейва восстанавливает здания из каталога с правками', () => {
    setTuningOverrides({ 'building.miner_mk1.production.ore': 2 });
    const restored = loadSavePayload({ buildings: [{ id: 'miner_mk1', count: 5 }] });
    const miner = restored.buildings!.find((b) => b.id === 'miner_mk1')!;
    expect(miner.production.ore?.toNumber()).toBe(2);
    expect(miner.count).toBe(5);
    expect(getTunedBuildingCatalog().find((b) => b.id === 'miner_mk1')!.production.ore?.toNumber()).toBe(2);
  });

  it('лимит склада пересчитывается сразу, без тика', () => {
    const before = S().resources.ore.max.toNumber();
    setTuningOverrides({ 'storage.base_max.ore': before * 3 });
    expect(S().resources.ore.max.toNumber()).toBeCloseTo(before * 3, 6);
  });
});

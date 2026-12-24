import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import type { Building, GameState, ResourceType } from '../gameTypes';
import { MAX_BUILDING_LEVEL, MAX_TOTAL_UPGRADE_SECONDS, cheapestUpgradeTile, planBulkUpgrade, planUpgrade } from './upgradePlan';
import { upgradeDurationSeconds } from './construction';
import { upgradePrice } from './baseStock';

const smelter = { id: 'x', baseCost: { ore: D(100) }, creditCost: D(10), count: 1 } as unknown as Building;
const have = (ore: number) => () => D(ore);

describe('до какого уровня хватит склада (bigplan 71, Б7)', () => {
  const one = upgradePrice(smelter, 1).ore!.toNumber();
  const two = one + upgradePrice(smelter, 2).ore!.toNumber();

  it('останавливается там, где кончается ресурс, и цена — сумма всех уровней', () => {
    const plan = planUpgrade(smelter, 1, have(two + 1), D(1e6), 500)!;
    expect(plan.level).toBe(3);
    expect(plan.price.ore!.toNumber()).toBeCloseTo(two, 6);
    expect(plan.seconds).toBeCloseTo(upgradeDurationSeconds(smelter, 1) + upgradeDurationSeconds(smelter, 2), 6);
  });

  it('кредиты держат так же, как ресурс', () => {
    expect(planUpgrade(smelter, 1, have(1e9), upgradePrice(smelter, 1).credits!, 500)!.level).toBe(2);
    expect(planUpgrade(smelter, 1, have(1e9), D(1), 500)).toBeNull();
  });

  it('один шаг — ровно один уровень; выше потолка не идёт; срок «МАКС» ограничен', () => {
    expect(planUpgrade(smelter, 1, have(1e9), D(1e9), 1)!.level).toBe(2);
    expect(planUpgrade(smelter, MAX_BUILDING_LEVEL, have(1e30), D(1e30), 1)).toBeNull();
    const all = planUpgrade(smelter, 1, () => D('1e60'), D('1e60'), MAX_BUILDING_LEVEL)!;
    expect(all.level).toBe(MAX_BUILDING_LEVEL);
    expect(all.seconds).toBe(MAX_TOTAL_UPGRADE_SECONDS);
  });
});

describe('какое здание дешевле всего поднять до третьего уровня (bigplan 73)', () => {
  const cheap = { id: 'cheap', baseCost: { ore: D(10) }, creditCost: D(10), count: 1 } as unknown as Building;
  const state = (over: { ore?: number; levels?: Record<string, number>; jobs?: Record<string, unknown> } = {}) =>
    ({
      buildings: [smelter, cheap],
      resources: { ore: { amount: D(over.ore ?? 1e6), max: D(1e9), production: D(0) } },
      currency: { credits: D(1e9) },
      grid: { tiles: { '1,1': 'x', '2,2': 'cheap', '3,3': 'x' }, tileLevels: over.levels ?? {}, tileJobs: over.jobs },
    }) as unknown as GameState;

  it('самое дешёвое, а не первое на поле', () => {
    expect(cheapestUpgradeTile(state(), 3)).toBe('2,2');
  });

  it('уже поднятые и занятые работой пропускает', () => {
    expect(cheapestUpgradeTile(state({ levels: { '2,2': 3, '3,3': 2 } }), 3)).toBe('3,3');
    expect(cheapestUpgradeTile(state({ jobs: { '2,2': {} } }), 3)).toBe('1,1');
    expect(cheapestUpgradeTile(state({ levels: { '1,1': 3, '2,2': 3, '3,3': 5 } }), 3)).toBeNull();
  });
});

describe('улучшить несколько зданий сразу (bigplan 73)', () => {
  const plant = (id: string, ore: number) =>
    ({ id, name: id, baseCost: { ore: D(ore) }, creditCost: D(10), production: { steel: D(1) }, count: 1 }) as unknown as Building;
  const buildings = [
    plant('steel_smelter_mk1', 100),
    plant('glass_factory_mk1', 10),
    plant('miner_mk1', 50),
    { id: 'turret_mk1', name: 't', baseCost: { ore: D(1) }, count: 1 } as unknown as Building,
  ];
  type Grid = Parameters<typeof planBulkUpgrade>[0];
  const field = (tiles: Record<string, string>, over: Partial<Grid> = {}): Grid => ({ tiles, tileLevels: {}, ...over });
  const ten = field(
    Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${i},0`, 'steel_smelter_mk1'])),
    { tileLevels: { '0,0': 3, '1,0': 2, '2,0': 7 } },
  );
  const plan = (grid: Grid, ore: number, credits = 1e12, steps = 1) =>
    planBulkUpgrade(grid, buildings, Object.keys(grid.tiles), (res: ResourceType) => D(res === 'ore' ? ore : 0), D(credits), steps);

  it.each([1, 5])('цена десяти зданий на +%i — сумма десяти одиночных улучшений', (steps) => {
    const bulk = plan(ten, 1e12, 1e12, steps);
    const singles = Object.keys(ten.tiles).map(
      (key) => planUpgrade(buildings[0], ten.tileLevels?.[key] ?? 1, () => D(1e12), D(1e12), steps)!,
    );
    const sum = (res: 'ore' | 'credits') => singles.reduce((acc, one) => acc.add(one.price[res]!), D(0)).toNumber();
    expect(bulk.items).toHaveLength(10);
    expect(bulk.eligible).toBe(10);
    expect(bulk.price.ore!.toNumber()).toBeCloseTo(sum('ore'), 4);
    expect(bulk.price.credits!.toNumber()).toBeCloseTo(sum('credits'), 4);
    // Работы идут разом: ждать самую долгую, а не сумму.
    expect(bulk.seconds).toBe(Math.max(...singles.map((one) => one.seconds)));
    for (const { key, from, plan: one } of bulk.items) expect(one.level, key).toBe(from + steps);
  });

  it('не хватает на все — сказано, на сколько хватает, и первыми идут дешёвые', () => {
    const full = plan(ten, 1e12);
    const three = upgradePrice(buildings[0], 1).ore!.toNumber() * 3;
    const some = plan(ten, three + 1);
    expect(some.items.map((item) => item.from)).toEqual([1, 1, 1]);
    expect(some.eligible).toBe(10);
    expect(some.price.ore!.toNumber()).toBeCloseTo(three, 6);
    expect(some.fullPrice.ore!.toNumber()).toBeCloseTo(full.price.ore!.toNumber(), 6);
    expect(plan(ten, 0).items).toHaveLength(0);
    expect(plan(ten, 1e12, 0).items).toHaveLength(0);
  });

  it('«+5» — либо все пять уровней, либо ничего', () => {
    const one = field({ '0,0': 'steel_smelter_mk1' });
    const need = planUpgrade(buildings[0], 1, () => D(1e12), D(1e12), 5)!.price.ore!.toNumber();
    expect(plan(one, need + 1, 1e12, 5).items[0].plan.level).toBe(6);
    expect(plan(one, need - 1, 1e12, 5).items).toHaveLength(0);
  });

  it('занятые, выработанные, предельные и те, кому уровень ничего не даёт, — мимо, с причиной', () => {
    const mixed = field(
      { '0,0': 'steel_smelter_mk1', '1,0': 'steel_smelter_mk1', '2,0': 'miner_mk1', '3,0': 'turret_mk1', '4,0': 'glass_factory_mk1' },
      {
        tileLevels: { '1,0': MAX_BUILDING_LEVEL },
        tileJobs: { '0,0': { kind: 'upgrade', buildingId: 'steel_smelter_mk1', startedAt: 0, duration: 1 } },
        depositReserves: { '2,0': { total: 100, left: 0 } } as unknown as Grid['depositReserves'],
      },
    );
    const bulk = plan(mixed, 1e12);
    expect(bulk.items.map((item) => item.key)).toEqual(['4,0']);
    expect(bulk.skipped).toEqual({ busy: 1, ruined: 1, useless: 1, max: 1 });
  });
});

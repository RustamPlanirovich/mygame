/** Авто-транспортировка с платформ (bigplan 71, А9): что уезжает, что остаётся и когда горит топливо. */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import type { Building, ResourceState, ResourceType } from '../gameTypes';
import { stepAutoTransport } from './platformExport';

const building = (id: string, production: Record<string, number>, consumption: Record<string, number> = {}) =>
  ({
    id,
    production: Object.fromEntries(Object.entries(production).map(([r, n]) => [r, D(n)])),
    consumption: Object.fromEntries(Object.entries(consumption).map(([r, n]) => [r, D(n)])),
  }) as unknown as Building;

const CATALOG = new Map(
  [
    building('miner', { ore: 1 }),
    building('gas_well', { natural_gas: 1 }),
    building('gas_plant', { energy: 10 }, { natural_gas: 0.5 }),
    building('smelter', { steel: 1 }, { ore: 1, carbon: 1 }),
    building('refinery', { gasoline: 1 }, { oil: 1 }),
    building('warehouse', {}),
  ].map((b) => [b.id, b]),
);

const stock = (amounts: Partial<Record<ResourceType, number>>, max = 1000) =>
  Object.fromEntries(
    Object.entries(amounts).map(([r, n]) => [r, { amount: D(n), max: D(max), production: D(0) }]),
  ) as Record<ResourceType, ResourceState>;

const platform = (ids: string[], amounts: Partial<Record<ResourceType, number>>) => ({
  grid: { tiles: Object.fromEntries(ids.map((id, i) => [`${i},0`, id])) },
  resources: stock(amounts),
});

const run = (
  platforms: Array<ReturnType<typeof platform>>,
  opts: { base?: Partial<Record<ResourceType, number>>; baseMax?: number; reserve?: number; gasoline?: number; dt?: number } = {},
) =>
  stepAutoTransport({
    platforms,
    buildingsById: CATALOG,
    base: (r) => ({ amount: D(opts.base?.[r] ?? 0), max: D(opts.baseMax ?? 1000) }),
    fuel: { reserve: D(opts.reserve ?? 100), liquidFuel: D(0), gasoline: D(opts.gasoline ?? 0) },
    dt: opts.dt ?? 1,
  });

const sent = (step: ReturnType<typeof run>) =>
  Object.fromEntries(Object.entries(step.delivered).map(([r, n]) => [r, n.toNumber()]));

describe('что уезжает на базу', () => {
  it('добытое уезжает по-прежнему: десятая доля запаса в секунду за 0,1 топлива', () => {
    const step = run([platform(['miner'], { ore: 200 })]);
    expect(sent(step)).toEqual({ ore: 20 });
    expect(step.platforms[0].resources.ore.amount.toNumber()).toBe(180);
    expect(step.fuelSpent.reserve.toNumber()).toBeCloseTo(0.1, 9);
  });

  it('сырьё завода и топливо станции, привезённые караваном, остаются, а сталь едет', () => {
    const step = run([platform(['smelter', 'gas_plant'], { ore: 300, carbon: 300, natural_gas: 300, steel: 50 })]);
    expect(sent(step)).toEqual({ steel: 5 });
  });

  it('груз каравана на платформе, которая его не делает, сразу назад не уезжает', () => {
    const step = run([platform(['miner', 'warehouse'], { ore: 100, steel: 200 })]);
    expect(sent(step)).toEqual({ ore: 10 });
    expect(step.platforms[0].resources.steel.amount.toNumber()).toBe(200);
  });

  it('своё сырьё своих же зданий держится до половины склада, на базу едет излишек', () => {
    expect(sent(run([platform(['gas_well', 'gas_plant'], { natural_gas: 500 })]))).toEqual({});
    expect(sent(run([platform(['gas_well', 'gas_plant'], { natural_gas: 700 })]))).toEqual({ natural_gas: 20 });
  });

  it('энергия платформы — не груз', () => {
    expect(sent(run([platform(['gas_plant'], { energy: 900 })]))).toEqual({});
  });

  it('больше свободного места на базе не увозят, в том числе двумя платформами сразу', () => {
    const step = run([platform(['miner'], { ore: 1000 }), platform(['miner'], { ore: 1000 })], { base: { ore: 850 } });
    expect(sent(step)).toEqual({ ore: 150 });
  });
});

describe('топливо', () => {
  it.each([
    ['склад платформы пуст', platform(['miner'], { ore: 0 }), {}],
    ['на платформе только сырьё заводов', platform(['smelter'], { ore: 500, carbon: 500 }), {}],
    ['накопилось меньше единицы', platform(['miner'], { ore: 0.4 }), {}],
    ['склад базы полон', platform(['miner'], { ore: 500 }), { base: { ore: 1000 } }],
  ] as const)('не тратится, когда везти нечего: %s', (_name, p, opts) => {
    const step = run([p], opts);
    expect(step.fuelSpent.reserve.toNumber()).toBe(0);
    expect(step.platforms[0]).toBe(p);
    // И о кончившемся топливе говорить незачем: рейса всё равно нет.
    expect(run([p], { ...opts, reserve: 0 }).stalled).toBe(false);
  });

  it('без топлива груз остаётся на платформе, и об этом известно', () => {
    const step = run([platform(['miner'], { ore: 200 })], { reserve: 0 });
    expect(step.stalled).toBe(true);
    expect(sent(step)).toEqual({});
    expect(step.platforms[0].resources.ore.amount.toNumber()).toBe(200);
  });

  it('десять платформ не платят из одного и того же остатка', () => {
    const ten = Array.from({ length: 10 }, () => platform(['miner'], { ore: 100 }));
    const step = run(ten, { reserve: 0.35 });
    expect(step.fuelSpent.reserve.toNumber()).toBeCloseTo(0.3, 9);
    expect(sent(step).ore).toBeCloseTo(30, 9);
    expect(step.stalled).toBe(true);
  });

  it('бензин может и приехать, и сгореть одним шагом: списанное и привезённое — разные числа', () => {
    const step = run([platform(['refinery'], { gasoline: 100 })], { reserve: 0, gasoline: 5 });
    expect(sent(step)).toEqual({ gasoline: 10 });
    expect(step.fuelSpent.gasoline.toNumber()).toBeCloseTo(0.1, 9);
  });
});

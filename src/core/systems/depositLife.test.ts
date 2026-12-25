import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { depositSeconds, endingDeposits } from './depositLife';
import { baseEffectsOf } from './mapBonuses';
import { createOutputMeter, noteOutputGain } from './outputMeter';

const MINER = 'miner_mk1';
const miner = BUILDINGS_WITH_PROXIMITY.find((b) => b.id === MINER)!;
const RATE = Number(miner.production.ore);
const PLANET = baseEffectsOf(null, []);

const grid = (left: Record<string, number>, over: object = {}) => ({
  tiles: Object.fromEntries(Object.keys(left).map((key) => [key, MINER])),
  tileLevels: {}, tileEvolutionLevels: {}, tileSettings: {},
  deposits: Object.fromEntries(Object.keys(left).map((key) => [key, 'ore' as const])),
  depositReserves: Object.fromEntries(Object.entries(left).map(([key, value]) => [key, { left: String(value), total: '1000' }])),
  ...over,
});

describe('на сколько хватит жилы (bigplan 77)', () => {
  it('делит остаток на нынешнюю добычу: уровень, режим и прибавки клетки', () => {
    const at = (over: object, meter = createOutputMeter()) => depositSeconds(grid({ '0,0': 600 }, over), miner, '0,0', meter, PLANET);
    expect(at({})).toBeCloseTo(600 / RATE, 5);
    expect(at({ tileLevels: { '0,0': 4 } })).toBeCloseTo(600 / RATE / 4, 5);
    const meter = createOutputMeter();
    noteOutputGain(meter, '0,0', 'ore', 3, 1);
    expect(at({}, meter)).toBeCloseTo(600 / RATE / 3, 5);
  });

  it('прибавка планеты жилу не тратит', () => {
    const planet = { ...PLANET, byResource: { ore: 2 } };
    const known = depositSeconds(grid({ '0,0': 600 }), miner, '0,0', createOutputMeter(), planet)!;
    expect(known).toBeCloseTo((600 / RATE) * 2, 5);
  });

  it('скоро кончатся: меньше десятой доли, ближайшая первой; пустые, выключенные и полные — нет', () => {
    const state = {
      buildings: BUILDINGS_WITH_PROXIMITY, maps: { currentMapId: null }, proceduralGalaxies: { galaxies: [] },
      grid: grid({ '0,0': 90, '1,0': 20, '2,0': 0, '3,0': 500, '4,0': 10 }, { tileDisabled: { '4,0': true }, tileJobs: {} }),
    } as unknown as Parameters<typeof endingDeposits>[0];
    expect(endingDeposits(state, createOutputMeter()).map((row) => row.key)).toEqual(['1,0', '0,0']);
  });
});

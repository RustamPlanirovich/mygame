import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import type { GridState } from '../gameTypes';
import { createOutputMeter, noteOutputGain } from './outputMeter';
import { buildFieldGraph } from './productionGraph';
import { ratesText, tileRates } from './tileRates';

const smelter = BUILDINGS_WITH_PROXIMITY.find((b) => b.id === 'steel_smelter_mk1')!;
const KEY = '4,4';
const grid = (over: Partial<GridState> = {}) =>
  ({ tileLevels: { [KEY]: 2 }, tileEvolutionLevels: {}, tileSettings: {}, deposits: {}, ...over }) as Required<Pick<GridState, 'tileSettings'>> & GridState;
const rate = (rates: ReturnType<typeof tileRates>, resource: string) =>
  [...rates.output, ...rates.input].find((r) => r.resource === resource)?.rate.toNumber();

describe('ставки одной клетки', () => {
  const passport = smelter.production!.steel!.toNumber();

  it('берут множители шага, а не паспорт', () => {
    const meter = createOutputMeter();
    noteOutputGain(meter, KEY, 'steel', 3, 1);
    meter.speed = 2;
    expect(rate(tileRates(grid(), smelter, KEY, 2, meter), 'steel')).toBeCloseTo(passport * 2 * 3 * 2);
    expect(rate(tileRates(grid(), smelter, KEY, 2), 'steel')).toBeCloseTo(passport * 2);
  });

  it('те же числа, что у «Цепочек» на этой же клетке', () => {
    const meter = createOutputMeter();
    noteOutputGain(meter, KEY, 'steel', 1.7, 1);
    const g = grid({ tileSettings: { [KEY]: { tileKey: KEY, buildingId: smelter.id, mode: 'overclock', autoSell: [] } } });
    const chain = buildFieldGraph({ ...g, tiles: { [KEY]: smelter.id }, buildings: [smelter], meter });
    const own = tileRates(g, smelter, KEY, 2, meter);
    expect(rate(own, 'steel')).toBeCloseTo(chain.get('steel')!.production.toNumber());
    expect(rate(own, 'ore')).toBeCloseTo(chain.get('ore')!.consumption.toNumber());
  });

  it('режим клетки — в ставке: в «Форсаже» выпуск ×1.5, в «Экономии» ×0.7 (bigplan 77)', () => {
    const inMode = (mode: 'normal' | 'overclock' | 'economy') =>
      rate(tileRates(grid({ tileSettings: { [KEY]: { tileKey: KEY, buildingId: smelter.id, mode, autoSell: [] } } }), smelter, KEY, 2), 'steel')!;
    expect(inMode('overclock') / inMode('normal')).toBeCloseTo(1.5);
    expect(inMode('economy') / inMode('normal')).toBeCloseTo(0.7);
  });

  it('уровень можно спросить следующий: выпуск и расход растут вместе', () => {
    const now = tileRates(grid(), smelter, KEY, 2);
    const next = tileRates(grid(), smelter, KEY, 3);
    expect(rate(next, 'steel')! / rate(now, 'steel')!).toBeCloseTo(1.5);
    expect(rate(next, 'ore')! / rate(now, 'ore')!).toBeCloseTo(1.5);
  });

  it('добытчик не на своей жиле не выпускает ничего', () => {
    const miner = BUILDINGS_WITH_PROXIMITY.find((b) => b.id === 'miner_mk1')!;
    expect(tileRates(grid(), miner, KEY, 1).output).toEqual([]);
    expect(ratesText(tileRates(grid({ deposits: { [KEY]: 'ore' } }), miner, KEY, 1).output)).toBe('Руда 0.60/с');
  });
});

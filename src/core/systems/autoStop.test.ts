/**
 * «Умное производство» останавливает только настоящий убыток (аудит 12.2026, п. 156).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { autoStoppedBuildings, marketMargin } from './autoStop';
import { D } from '../math/format';
import { setTuningOverrides } from '../tuning/tuning';
import type { Building } from '../gameTypes';

afterEach(() => setTuningOverrides({}));

const b = (
  id: string,
  production: Record<string, number>,
  consumption: Record<string, number>,
  energyConsumption = 0,
): Building =>
  ({
    id, name: id, description: '', count: 1, costFactor: 1.2, baseCost: {},
    production: Object.fromEntries(Object.entries(production).map(([res, n]) => [res, D(n)])),
    consumption: Object.fromEntries(Object.entries(consumption).map(([res, n]) => [res, D(n)])),
    energyConsumption: D(energyConsumption),
  }) as Building;

const PRICES = { ore: D(2), steel: D(15), copper: D(8), integrated_circuit: D(60), computer: D(120) };
const stopped = (list: Building[], canStop = (_id: string) => true, prices: typeof PRICES = PRICES) =>
  [...(autoStoppedBuildings(list, prices, canStop) ?? [])].sort();

const LOSS = b('loss', { steel: 0.1 }, { ore: 2 });
const PROFIT = b('profit', { steel: 0.4 }, { ore: 0.8 }, 7);

describe('кого останавливать', () => {
  it('убыточного — да, прибыльного — нет', () => {
    expect(stopped([LOSS, PROFIT])).toEqual(['loss']);
  });

  it('энергоёмкий завод с дорогой продукцией не убыточен: ⚡ стоит не 1 ₡', () => {
    expect(marketMargin(PROFIT, PRICES)).toBeCloseTo(6 - 1.6 - 0.7, 9);
    // Владелец может вернуть прежнюю строгость в редакторе.
    setTuningOverrides({ 'policies.auto_stop_energy_price': 1 });
    expect(stopped([PROFIT])).toEqual(['profit']);
  });

  it('здание без выпуска не трогаем, сколько бы оно ни тратило', () => {
    expect(marketMargin(b('lab', {}, { steel: 5 }, 100), PRICES)).toBeNull();
    expect(stopped([b('lab', {}, { steel: 5 }, 100)])).toEqual([]);
  });

  it('выпуск без рыночной цены не считается убытком', () => {
    expect(stopped([b('condenser', { omega_matter: 0.01 }, { steel: 5 })])).toEqual([]);
  });

  it('неотключаемое здание не трогаем', () => {
    expect(stopped([LOSS], () => false)).toEqual([]);
  });

  it('ноль — не убыток', () => {
    expect(stopped([b('even', { steel: 0.2 }, { ore: 1.5 })])).toEqual([]);
  });
});

describe('цепочки', () => {
  const IC = b('ic', { integrated_circuit: 0.01 }, { copper: 0.2 });
  const COPPER = b('copper', { copper: 0.2 }, { ore: 2 });
  const COMPUTER = b('computer', { computer: 0.1 }, { integrated_circuit: 0.1 });

  it('поставщик работающего завода работает, и его поставщик тоже', () => {
    expect(stopped([IC])).toEqual(['ic']);
    expect(stopped([COPPER, IC])).toEqual(['copper', 'ic']);
    expect(stopped([COPPER, IC, COMPUTER])).toEqual([]);
  });

  it('последнее звено убыточно — встаёт вся цепочка', () => {
    const cheap = { ...PRICES, computer: D(1) };
    expect(stopped([COPPER, IC, COMPUTER], undefined, cheap)).toEqual(['computer', 'copper', 'ic']);
  });

  it('сам себе потребитель — не причина работать', () => {
    expect(stopped([b('loop', { steel: 0.1 }, { steel: 0.2 })])).toEqual(['loop']);
  });
});

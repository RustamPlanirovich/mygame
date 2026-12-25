/** Окно сноса предупреждает, что энергия уйдёт в минус (bigplan 77). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { energyAfterDemolition, energyWarning } from './demolitionEnergy';

const rates = (production: number, consumption: number) => ({
  energyProduction: D(production),
  energyConsumption: D(consumption),
  energyDemonRent: D(0.5),
  energyOther: D(0),
});
const flows = { '1,1': 5, '2,2': 3, '3,3': -4 };

describe('энергия после сноса', () => {
  it('без генератора станция уходит в минус — называет, на сколько', () => {
    const after = energyAfterDemolition(rates(8, 4), flows, ['1,1']);
    expect(after?.toNumber()).toBeCloseTo(-1.5);
    expect(energyWarning(after)).toBe('После сноса энергия: −1.50/с');
  });

  it('хватает и без него — молчит', () => {
    expect(energyAfterDemolition(rates(20, 4), flows, ['1,1'])).toBeNull();
    expect(energyWarning(null)).toBeUndefined();
  });

  it('потребителя сносят и при минусе: он не виноват', () => {
    expect(energyAfterDemolition(rates(8, 10), flows, ['3,3'])).toBeNull();
    expect(energyAfterDemolition(rates(8, 10), flows, ['9,9'])).toBeNull();
  });

  it('считает всех выделенных разом, каждую клетку — один раз', () => {
    expect(energyAfterDemolition(rates(8, 4), flows, ['1,1', '2,2', '2,2'])?.toNumber()).toBeCloseTo(-4.5);
  });
});

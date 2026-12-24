/**
 * Обещанное на карточке политики равно тому, что выходит в шаге (bigplan 71).
 *
 * Скорость заводов умножает и расход энергии. Политика с собственным множителем расхода платила за
 * неё дважды: «Сверхурочная работа» обещала +50 % и брала +95 %, «Энергосбережение» — −30 % и −44 %.
 */
import { describe, expect, it } from 'vitest';
import { POLICIES } from '../constants/policies';
import type { Building, PolicyId } from '../gameTypes';
import { D } from '../math/format';
import { computeEnergyBalance } from '../systems/energyBalance';
import { aggregatePolicyEffects } from './policyEffects';

const building = (id: string, extra: Partial<Building>): Building =>
  ({ id, name: id, description: '', baseCost: {}, count: 1, ...extra }) as unknown as Building;

/** Энергия одной станции и одной шахты — как их считает шаг с этими политиками. */
function energyWith(active: PolicyId[]) {
  const fx = aggregatePolicyEffects(active);
  const balance = computeEnergyBalance({
    buildings: [
      building('station', { production: { energy: D(100) } }),
      building('mine', { energyConsumption: D(10) }),
    ],
    tilesByBuildingId: new Map([['station', ['0,0']], ['mine', ['1,0']]]),
    tileDisabled: {},
    tileLevels: {},
    tileEvolutionLevels: {},
    autoStoppedBuildingIds: null,
    buildingTypeMultipliers: fx.buildingTypeMultipliers,
    waveActive: false,
    repeatableEnergyEfficiency: 1,
    policyEnergyConsumption: fx.energyConsumption,
    policyEnergyProduction: fx.energyProduction,
    specialConsumption: fx.specials.consumption,
    energyDeficitRelief: 0,
    storedEnergy: D(0),
    dtFacilities: fx.production * fx.specials.productionSpeed,
    dt: 1,
  });
  return { demand: balance.consumption.toNumber() / 10, output: balance.production.toNumber() / 100 };
}

const all = Object.values(POLICIES);

describe('расход энергии политики — тот, что на карточке', () => {
  it.each(all.filter((p) => p.effects.energyConsumptionMultiplier !== undefined).map((p) => [p.name, p] as const))(
    '%s',
    (_name, policy) => {
      expect(energyWith([policy.id]).demand).toBeCloseTo(policy.effects.energyConsumptionMultiplier!, 9);
    },
  );

  it('две политики вместе — произведение обещанного, а не скоростей', () => {
    expect(energyWith(['overtime', 'energy_saving']).demand).toBeCloseTo(1.5 * 0.7, 9);
  });

  it('политика, которая про энергию молчит, поднимает расход вместе с выпуском: быстрее завод — больше энергии', () => {
    expect(energyWith(['industrial_revolution']).demand).toBeCloseTo(1.15, 9);
    expect(energyWith(['overtime', 'industrial_revolution']).demand).toBeCloseTo(1.5 * 1.15, 9);
  });
});

describe('выработка станций', () => {
  it('своя прибавка политики к выработке — итог, а не множитель поверх её же скорости', () => {
    expect(energyWith(['divine_machine']).output).toBeCloseTo(1.1, 9);
  });

  it('множитель производства действует и на станции — так и написано на карточке', () => {
    expect(energyWith(['overtime']).output).toBeCloseTo(1.3, 9);
    expect(energyWith(['energy_saving']).output).toBeCloseTo(0.8, 9);
  });
});

import { afterEach, describe, expect, it } from 'vitest';
import type { Building } from '../core/gameTypes';
import { D } from '../core/math/format';
import { setTuningOverrides } from '../core/tuning/tuning';
import { calculateAllBuildingsROI, calculateBuildingROI } from './roiCalculator';

const building = (patch: Partial<Building>): Building =>
  ({ id: 'x', name: 'Здание', description: '', baseCost: {}, costFactor: 1, production: {}, count: 1, ...patch }) as Building;

// Цены рынка: руда 2, углерод 4, сталь 15.
const SMELTER = building({
  id: 'smelter', name: 'Плавильня',
  baseCost: { ore: D(100), energy: D(500) }, creditCost: D(800),
  production: { steel: D(1) }, consumption: { ore: D(2), energy: D(3) }, energyConsumption: D(1),
});

describe('окупаемость зданий (аудит 12.2026, п. 168)', () => {
  afterEach(() => setTuningOverrides({}));

  it('цена — ресурсы по рынку и кредиты, прибыль — выпуск минус сырьё, энергия отдельно', () => {
    const roi = calculateBuildingROI(SMELTER)!;
    expect(roi.totalCost.toNumber()).toBe(1000);
    expect(roi.netProfitPerSec.toNumber()).toBe(11);
    expect(roi.paybackSeconds).toBeCloseTo(1000 / 11, 9);
    expect(roi.energyPerSec.toNumber()).toBe(4);
  });

  it('число построенных на срок не влияет', () => {
    expect(calculateBuildingROI({ ...SMELTER, count: 10 })!.paybackSeconds).toBe(calculateBuildingROI(SMELTER)!.paybackSeconds);
  });

  it('берёт цену рынка, а не свою таблицу', () => {
    setTuningOverrides({ 'market.price.steel': 30 });
    expect(calculateBuildingROI(SMELTER)!.revenuePerSec.toNumber()).toBe(30);
  });

  it('сырьё дороже выпуска — не окупается', () => {
    const roi = calculateBuildingROI({ ...SMELTER, consumption: { ore: D(20) } })!;
    expect(roi.paybackSeconds).toBeNull();
    expect(roi.profitability).toBe('negative');
  });

  it('генератор, склад и непостроенное в таблицу не попадают', () => {
    const generator = building({ id: 'g', production: { energy: D(5) } });
    const store = building({ id: 's' });
    expect(calculateAllBuildingsROI([generator, store, { ...SMELTER, count: 0 }, SMELTER]).map((r) => r.buildingId)).toEqual(['smelter']);
  });
});

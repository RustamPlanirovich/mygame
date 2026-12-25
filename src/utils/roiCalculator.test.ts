import { afterEach, describe, expect, it } from 'vitest';
import type { Building } from '../core/gameTypes';
import { D } from '../core/math/format';
import { setTuningOverrides } from '../core/tuning/tuning';
import { calculateAllBuildingsROI, calculateBuildingROI, incomeText, paybackText } from './roiCalculator';

const building = (patch: Partial<Building>): Building =>
  ({ id: 'x', name: 'Здание', description: '', baseCost: {}, costFactor: 1, production: {}, count: 1, ...patch }) as Building;

// Цены рынка: руда 2, углерод 4, сталь 15.
const SMELTER = building({
  id: 'smelter', name: 'Плавильня',
  baseCost: { ore: D(100), energy: D(500) }, creditCost: D(800),
  production: { steel: D(1) }, consumption: { ore: D(2), energy: D(3) }, energyConsumption: D(1),
});

const costOf = (b: Building) => ({ ...b.baseCost, credits: b.creditCost ?? D(0) });
const none: ReadonlySet<string> = new Set();
const roiOf = (b: Building, full = none) => calculateBuildingROI(b, costOf(b), full);

describe('окупаемость зданий (аудит 12.2026, п. 168)', () => {
  afterEach(() => setTuningOverrides({}));

  it('цена — ресурсы, энергия и кредиты, прибыль — выпуск минус сырьё, расход сети отдельно', () => {
    const roi = roiOf(SMELTER)!;
    // Руда 100 × 2 + энергия 500 + кредиты 800.
    expect(roi.totalCost.toNumber()).toBe(1500);
    // Сталь 15 − руда 2 × 2 − энергия рецепта 3; расход сети (1) в прибыль не входит.
    expect(roi.netProfitPerSec.toNumber()).toBe(8);
    expect(roi.paybackSeconds).toBeCloseTo(1500 / 8, 9);
    expect(roi.energyPerSec.toNumber()).toBe(4);
  });

  it('чем полон склад, то не стоит ничего: ни выпуск, ни сырьё (bigplan 73)', () => {
    expect(roiOf(SMELTER, new Set(['steel']))).toMatchObject({ paybackSeconds: null, fullOutputs: ['steel'] });
    expect(roiOf(SMELTER, new Set(['ore']))!.netProfitPerSec.toNumber()).toBe(12);
    // А в цене постройки руда со склада остаётся ценой.
    expect(roiOf(SMELTER, new Set(['ore']))!.totalCost.toNumber()).toBe(1500);
  });

  it('число построенных на срок не влияет', () => {
    expect(roiOf({ ...SMELTER, count: 10 })!.paybackSeconds).toBe(roiOf(SMELTER)!.paybackSeconds);
  });

  it('берёт цену рынка, а не свою таблицу', () => {
    setTuningOverrides({ 'market.price.steel': 30 });
    expect(roiOf(SMELTER)!.revenuePerSec.toNumber()).toBe(30);
  });

  it('сырьё дороже выпуска — не окупается', () => {
    const roi = roiOf({ ...SMELTER, consumption: { ore: D(20) } })!;
    expect(roi.paybackSeconds).toBeNull();
    expect(roi.profitability).toBe('negative');
  });

  it('генератор считается по той же цене энергии, что в цене постройки; склад и непостроенное в таблицу не попадают', () => {
    const generator = building({ id: 'g', creditCost: D(5000), production: { energy: D(5) } });
    const store = building({ id: 's' });
    expect(calculateAllBuildingsROI([generator, store, { ...SMELTER, count: 0 }, SMELTER], costOf, none).map((r) => r.buildingId)).toEqual(['smelter', 'g']);
  });

  it('открытое, но ещё не построенное — тоже в таблице, закрытое — нет (bigplan 77)', () => {
    const fresh = { ...SMELTER, id: 'fresh', count: 0 };
    const closed = { ...SMELTER, id: 'closed', count: 0 };
    const rows = calculateAllBuildingsROI([fresh, closed, SMELTER], costOf, none, (b) => b.id === 'fresh');
    expect(rows.map((r) => [r.buildingId, r.count])).toEqual([['fresh', 0], ['smelter', 1]]);
  });

  it('строка каталога говорит доход и срок словами (bigplan 77)', () => {
    expect(incomeText(roiOf(SMELTER)!)).toBe('≈ +8.00 ₡/с');
    expect(paybackText(roiOf(SMELTER)!)).toMatch(/^Окупится за \S.* по ценам рынка\.$/);
    // Медленный доход — за час: «+0.00 ₡/с» выглядело как «ничего».
    expect(incomeText(roiOf({ ...SMELTER, production: { steel: D(0.0001) }, consumption: {} })!)).toBe('≈ +5.40 ₡/ч');
    const loss = roiOf({ ...SMELTER, consumption: { ore: D(20) } })!;
    expect(incomeText(loss)).toBe('≈ −25.0 ₡/с');
    expect(paybackText(loss)).toMatch(/не окупится/);
    const full = roiOf(SMELTER, new Set(['steel']))!;
    expect(incomeText(full)).toBe('склад полон');
    expect(paybackText(full)).toMatch(/^Склад уже полон: Сталь\./);
  });
});

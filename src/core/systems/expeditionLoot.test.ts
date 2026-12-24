import { describe, expect, it } from 'vitest';
import Decimal from 'break_eternity.js';
import { expeditionLootLine, expeditionPlan } from './expeditionLoot';
import { formatNumber } from '../math/format';

const D = (n: number) => new Decimal(n);

describe('expeditionLootLine', () => {
  it('место есть — вся добыча, с русским названием', () => {
    const line = expeditionLootLine('steel', D(120), D(0), D(1000));
    expect(line).toBe(`Сталь: +${formatNumber(D(120))}`);
  });

  it('склад почти полон — обещает только то, что легло', () => {
    const line = expeditionLootLine('steel', D(120), D(970), D(1000));
    expect(line).toContain(`+${formatNumber(D(30))}`);
    expect(line).toContain(`не поместилось ${formatNumber(D(90))}`);
  });

  it('склад полон — плюса нет вовсе', () => {
    expect(expeditionLootLine('steel', D(120), D(1000), D(1000))).not.toContain('+');
    // Вместимость могла уменьшиться: на складе лежит больше предела.
    expect(expeditionLootLine('steel', D(120), D(1500), D(1000))).not.toContain('+');
  });
});

describe('expeditionPlan — кнопка обещает тот вылет, который случится (bigplan 73)', () => {
  const mk1 = { hull: 'hull_mk1', engine: 'engine_mk1', cargo: 'cargo_mk1' } as const;

  it('без улучшений — полминуты, обычная добыча, сталь 35 %, аномалий нет', () => {
    expect(expeditionPlan({ installed: mk1 }, { levels: { subspace: 0, anomaly: 0 } }, 1)).toEqual({
      durationMs: 30_000,
      rewardMult: 1,
      chances: { steel: 0.35, anomaly: 0 },
    });
  });

  it('навигация ускоряет, сканеры дают аномалии, артефакт поднимает оба шанса', () => {
    const plan = expeditionPlan({ installed: { ...mk1, cargo: 'cargo_mk2' } }, { levels: { subspace: 5, anomaly: 4 } }, 1.5);
    expect(plan.durationMs).toBe(24_000);
    expect(plan.rewardMult).toBeCloseTo(1.45);
    expect(plan.chances.steel).toBeCloseTo(0.525);
    expect(plan.chances.anomaly).toBeCloseTo(0.15);
  });
});

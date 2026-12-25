import { describe, expect, it } from 'vitest';
import Decimal from 'break_eternity.js';
import { expeditionPlan, expeditionReport } from './expeditionLoot';
import { settleResourceReward } from './rewardGrant';

const D = (n: number) => new Decimal(n);

describe('expeditionReport (bigplan 77)', () => {
  const report = (held: number, anomaly = false) =>
    expeditionReport(settleResourceReward({ ore: D(86), ice: D(52) }, () => ({ held: D(held), cap: D(1000) })), 2, anomaly);

  it('детали матрицы — первыми, числа целые', () => {
    expect(report(0)).toBe('Детали матрицы: 2. Получено: Руда 86, Лёд 52.');
    expect(report(0, true)).toMatch(/^Аномалия! /);
  });

  it('склад полон — вместо добычи кредиты, а не «пропало»', () => {
    // Вместимость могла уменьшиться: на складе лежит больше предела.
    for (const held of [1000, 1500]) {
      expect(report(held)).toMatch(/На склад не поместилось: Руда 86, Лёд 52 — вместо этого \d+ ₡/);
      expect(report(held)).not.toContain('Получено');
    }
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

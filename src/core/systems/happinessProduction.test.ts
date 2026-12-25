/** Счастье → выпуск заводов: полоса обычного счастья, края и правки из редактора (аудит 12.2026, п. 163). */

import { afterEach, describe, expect, it } from 'vitest';
import { setTuningOverrides } from '../tuning/tuning';
import { getHappinessTier } from '../constants/cultureLevels';
import { happinessProductionMultiplier as mult } from './happinessProduction';

afterEach(() => setTuningOverrides({}));

describe('множитель счастья', () => {
  it('обычное счастье ничего не меняет, наверху +30%, внизу −10% (bigplan 79)', () => {
    // 44–52 держит база без культуры в главах 1–6, 60 — база с одной библиотекой.
    for (const h of [40, 44, 50, 52, 60]) expect(mult(h)).toBe(1);
    expect(mult(100)).toBeCloseTo(1.3, 9);
    expect(mult(0)).toBeCloseTo(0.9, 9);
    expect(mult(80)).toBeCloseTo(1.15, 9);
    expect(mult(20)).toBeCloseTo(0.95, 9);
  });

  it('растёт вместе со счастьем и без скачков', () => {
    for (let h = 0; h < 100; h += 0.5) {
      const step = mult(h + 0.5) - mult(h);
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(0.004);
    }
  });

  it('пределы и полосу правит владелец, ноль выключает', () => {
    setTuningOverrides({ 'culture.happiness_production_bonus': 0.5, 'culture.happiness_production_penalty': 0 });
    expect(mult(100)).toBeCloseTo(1.5, 9);
    expect(mult(0)).toBe(1);
    setTuningOverrides({ 'culture.happiness_normal_from': 50, 'culture.happiness_normal_to': 50 });
    expect(mult(25)).toBeCloseTo(0.95, 9);
    expect(mult(75)).toBeCloseTo(1.15, 9);
  });

  it('кривые числа не ломают выпуск', () => {
    expect(mult(Number.NaN)).toBe(1);
    expect(mult(500)).toBeCloseTo(1.3, 9);
    expect(mult(-5)).toBeCloseTo(0.9, 9);
    // Границы правят по одной: «от» выше «до», полоса у самого края.
    for (const [from, to] of [[80, 60], [0, 0], [100, 100], [0, 100]]) {
      setTuningOverrides({ 'culture.happiness_normal_from': from, 'culture.happiness_normal_to': to });
      for (const h of [0, 30, 70, 100]) {
        expect(mult(h)).toBeGreaterThanOrEqual(0.9 - 1e-9);
        expect(mult(h)).toBeLessThanOrEqual(1.3 + 1e-9);
      }
    }
  });
});

describe('ступень счастья', () => {
  it('дробное значение между ступенями остаётся в нижней, а не становится «Нейтрально»', () => {
    expect(getHappinessTier(20.5).tier).toBe('miserable');
    expect(getHappinessTier(40.9).tier).toBe('discontent');
    expect(getHappinessTier(80.5).tier).toBe('content');
    expect(getHappinessTier(0).tier).toBe('miserable');
    expect(getHappinessTier(21).tier).toBe('discontent');
    expect(getHappinessTier(50).tier).toBe('neutral');
    expect(getHappinessTier(100).tier).toBe('happy');
  });
});

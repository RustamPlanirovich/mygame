/**
 * Пик производства забега (Scens/19, этап 0.2).
 *
 * Проверяется свойство, ради которого модуль появился: то, что игрок может наштамповать
 * без добычи, стоит ноль; то, что база производит, — больше нуля и растёт сублинейно.
 */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { productionValuePerSec, quantumPointsForPeak } from './runPeak';

describe('стоимость производства в секунду', () => {
  it('энергия цены не имеет: десять генераторов — ноль', () => {
    expect(productionValuePerSec({ energy: D(10) }, 1).toNumber()).toBe(0);
  });

  it('обесточенная база — ноль, сколько бы майнеров ни стояло', () => {
    expect(productionValuePerSec({ ore: D(6) }, 0).toNumber()).toBe(0);
  });

  it('нетто-ставки × базовая цена × эффективность', () => {
    // руда 2 ₡, сталь 15 ₡; отрицательное нетто (руда ушла в плавильню) не вычитается.
    const value = productionValuePerSec({ ore: D(-1), steel: D(0.8), energy: D(3) }, 0.5);
    expect(value.toNumber()).toBeCloseTo(0.8 * 15 * 0.5, 6);
  });

  it('эффективность выше единицы не раздувает стоимость', () => {
    expect(productionValuePerSec({ ore: D(1) }, 3).toNumber()).toBe(2);
  });
});

describe('QP за пик', () => {
  it('корень, округлённый вниз: 14 ₡/с — 3 QP, ноль — ноль', () => {
    expect(quantumPointsForPeak(D(14))).toBe(3);
    expect(quantumPointsForPeak(D(0))).toBe(0);
    expect(quantumPointsForPeak(undefined)).toBe(0);
  });

  it('поздняя база не взрывает шкалу: миллион в секунду — тысяча QP, а не двести тысяч', () => {
    expect(quantumPointsForPeak(D(1_000_000))).toBe(1000);
  });
});

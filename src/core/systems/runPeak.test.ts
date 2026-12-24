/**
 * Пик производства забега (Scens/19, этап 0.2).
 *
 * Проверяется свойство, ради которого модуль появился: то, что игрок может наштамповать
 * без добычи, стоит ноль; то, что база производит, — больше нуля и растёт сублинейно.
 */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { advancePeakMeter, createPeakMeter, productionValuePerSec, quantumPointsForPeak } from './runPeak';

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

describe('измеритель пика: среднее фактического выпуска (аудит 12.2026, п. 154)', () => {
  const RUN = {};
  const steady = (seconds: number, dt: number, orePerSec: number) => {
    const meter = createPeakMeter();
    let peak = D(0);
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      peak = peak.max(advancePeakMeter(meter, { runKey: RUN, peak, net: { ore: D(orePerSec * dt) }, dt }));
    }
    return { meter, peak: peak.toNumber() };
  };

  it('ровный выпуск за минуту выходит на свою стоимость, за секунду — ещё нет', () => {
    expect(steady(120, 0.05, 3).peak).toBeCloseTo(6, 6);
    expect(steady(1, 0.05, 3).peak).toBeLessThan(1);
  });

  it('шаг 0,05 и 0,1 с дают один пик', () => {
    expect(steady(7, 0.05, 3).peak).toBeCloseTo(steady(7, 0.1, 3).peak, 9);
  });

  it('удачный шаг пика не делает', () => {
    const { meter, peak } = steady(120, 0.05, 3);
    const lucky = advancePeakMeter(meter, { runKey: RUN, peak: D(peak), net: { ore: D(3 * 0.05 * 2) }, dt: 0.05 });
    expect(lucky.toNumber()).toBeLessThan(peak * 1.01);
  });

  it('добыча, съеденная заводом, не считается дважды', () => {
    const meter = createPeakMeter();
    let value = D(0);
    for (let i = 0; i < 2000; i++) {
      value = advancePeakMeter(meter, { runKey: RUN, peak: D(0), net: { ore: D(-0.01), steel: D(0.02) }, dt: 0.05 });
    }
    expect(value.toNumber()).toBeCloseTo((0.02 / 0.05) * 15, 6);
  });

  it('буст ×7 на 30 с не меняет среднее ни на одном шаге: ни в начале, ни в конце (bigplan 71)', () => {
    const { meter, peak } = steady(120, 0.2, 3);
    for (let i = 0; i < 300; i++) {
      const boost = i < 150 ? 7 : 1;
      const value = advancePeakMeter(meter, { runKey: RUN, peak: D(peak), net: { ore: D(3 * 0.2 * boost) }, dt: 0.2, boost });
      expect(value.toNumber()).toBeCloseTo(6, 6);
    }
  });

  it('новый забег начинает среднее с нуля: сменилась карта или пик в состоянии стал меньше', () => {
    const { meter, peak } = steady(120, 0.05, 1000);
    const next = advancePeakMeter(meter, { runKey: RUN, peak: D(0), net: {}, dt: 0.05 });
    expect(next.toNumber()).toBe(0);

    const other = steady(120, 0.05, 1000).meter;
    expect(advancePeakMeter(other, { runKey: {}, peak: D(peak * 2), net: {}, dt: 0.05 }).toNumber()).toBe(0);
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

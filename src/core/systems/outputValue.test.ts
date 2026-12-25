/** Число «Выпуск» в шапке: выпуск за вычетом расхода, а не изменение склада (bigplan 77). */
import { describe, expect, it } from 'vitest';
import { BASE_RESOURCE_PRICES } from '../constants/market';
import { D } from '../math/format';
import { createOutputValueMeter, noteOutputValue } from './outputValue';

const run = {};
const steel = BASE_RESOURCE_PRICES.steel!;
const play = (meter: ReturnType<typeof createOutputValueMeter>, perSecond: number, seconds: number, dt = 0.2, key: unknown = run) => {
  for (let i = 0; i < Math.round(seconds / dt); i += 1) {
    noteOutputValue(meter, { runKey: key, net: { steel: D(perSecond * dt), ore: D(-dt) }, dt });
  }
};

describe('выпуск базы в ₡/с', () => {
  it('верен с первой секунды и не зависит от длины шага', () => {
    for (const dt of [0.05, 0.1, 0.2]) {
      const meter = createOutputValueMeter();
      play(meter, 2, 1, dt);
      // Расход чужого сырья со склада выпуска не отнимает: цена стали — уже добавленная стоимость.
      expect(meter.value.toNumber()).toBeCloseTo(2 * D(steel).toNumber(), 6);
    }
  });

  it('идёт за переменой за несколько секунд, а не прыжком', () => {
    const meter = createOutputValueMeter();
    play(meter, 1, 5);
    play(meter, 11, 1);
    const early = meter.value.div(steel).toNumber();
    expect(early).toBeGreaterThan(2);
    expect(early).toBeLessThan(6);
    play(meter, 11, 20);
    expect(meter.value.div(steel).toNumber()).toBeCloseTo(11, 1);
  });

  it('новая партия чужого числа не наследует', () => {
    const meter = createOutputValueMeter();
    play(meter, 100, 5);
    play(meter, 1, 1, 0.2, {});
    expect(meter.value.div(steel).toNumber()).toBeCloseTo(1, 6);
  });
});

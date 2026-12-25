import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import type { DemonsState } from '../gameTypes';
import { brokerKeep, brokerSales, createBrokerMeter, noteBrokerSales } from './broker';

const run = (seconds: number, credits: number, energy = 0, dt = 0.2, meter = createBrokerMeter()) => {
  for (let i = 0; i < Math.round(seconds / dt); i++) noteBrokerSales(meter, dt, D(credits * dt), D(energy * dt), credits > 0);
  return meter;
};

describe('выручка Брокера (bigplan 73)', () => {
  it('складывает кредиты и энергию и говорит, за сколько минут', () => {
    const sales = brokerSales(run(150, 2, 1));
    expect(sales.credits.toNumber()).toBeCloseTo(300, 6);
    expect(sales.energy.toNumber()).toBeCloseTo(150, 6);
    expect(sales.minutes).toBe(3);
  });

  it('помнит только последний час: выключенный Брокер через час показывает ноль', () => {
    const meter = run(600, 5);
    run(1800, 0, 0, 1, meter);
    expect(brokerSales(meter).credits.toNumber()).toBeCloseTo(3000, 6);
    run(3600, 0, 0, 1, meter);
    expect(brokerSales(meter).credits.toNumber()).toBe(0);
    expect(brokerSales(meter).minutes).toBe(60);
  });

  it('число шагов в секунду итога не меняет, а длинный шаг не застревает в одной минуте', () => {
    expect(brokerSales(run(120, 3, 0, 0.1)).credits.toNumber()).toBeCloseTo(brokerSales(run(120, 3, 0, 1)).credits.toNumber(), 6);
    const meter = createBrokerMeter();
    noteBrokerSales(meter, 600, D(10), D(0), true);
    expect(brokerSales(meter)).toMatchObject({ minutes: 11 });
    noteBrokerSales(meter, 0, D(99), D(0), true);
    expect(brokerSales(meter).credits.toNumber()).toBe(10);
  });

  it('минуты идут с включения, а не с загрузки страницы; короткая пауза счёт не обнуляет (bigplan 77)', () => {
    const meter = run(14 * 60, 0);
    run(30, 2, 0, 0.2, meter);
    expect(brokerSales(meter).minutes).toBe(1);
    run(120, 0, 0, 0.2, meter);
    run(30, 2, 0, 0.2, meter);
    expect(brokerSales(meter).minutes).toBe(4);
    expect(brokerSales(meter).credits.toNumber()).toBeCloseTo(120, 6);
  });
});

describe('счёт выручки идёт с включения (bigplan 77)', () => {
  it('простоял выключенным 40 минут, включили — «за 1 минуту», а не «за 41»', () => {
    const meter = createBrokerMeter();
    for (let i = 0; i < 2400; i++) noteBrokerSales(meter, 1, D(0), D(0), false);
    expect(brokerSales(meter).minutes).toBe(41);
    noteBrokerSales(meter, 0.2, D(5), D(0), true);
    expect(brokerSales(meter)).toMatchObject({ minutes: 1 });
    expect(brokerSales(meter).credits.toNumber()).toBe(5);
    // Дальше счёт копится: каждый следующий шаг его не обнуляет.
    for (let i = 0; i < 70; i++) noteBrokerSales(meter, 1, D(1), D(0), true);
    expect(brokerSales(meter).credits.toNumber()).toBe(75);
    expect(brokerSales(meter).minutes).toBe(2);
  });
});

describe('сколько Брокер оставит на складе (bigplan 77)', () => {
  const demons = (active: boolean, kept: string[] = []) =>
    ({
      active: { smart_broker: active },
      brokerExcludeFromAutoSell: Object.fromEntries(kept.map((r) => [r, true])),
    }) as unknown as DemonsState;

  it('девять десятых, а выключенный Брокер и «Не продавать» склада не касаются', () => {
    expect(brokerKeep('ore', D(79_000), demons(true))!.toNumber()).toBeCloseTo(71_100, 6);
    expect(brokerKeep('ore', D(79_000), demons(false))).toBeNull();
    expect(brokerKeep('ore', D(79_000), demons(true, ['ore']))).toBeNull();
    expect(brokerKeep('ice', D(79_000), demons(true, ['ore']))).not.toBeNull();
  });
});

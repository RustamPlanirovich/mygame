/** Ставка «±N/с»: разовое поступление — не добыча (п. 139). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { netRatePerSecond, smoothRate } from './netRate';

/** Шаги подряд: на каждом склад меняется на `delta`, разовое приходит на первом. */
function run(seconds: number, dt: number, perSecond: number, oneOff = 0, prev = 0): number {
  let rate = D(prev);
  let amount = D(100);
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    const gift = i === 0 ? D(oneOff) : undefined;
    const after = amount.add(perSecond * dt).add(gift ?? 0);
    rate = netRatePerSecond({ prev: rate, before: amount, after, max: D(1e6), oneOff: gift, dt });
    amount = after;
  }
  return rate.toNumber();
}

describe('ставка ресурса', () => {
  it('сходится к настоящей скорости и садится на неё ровно', () => {
    expect(run(30, 0.05, 1.5)).toBeCloseTo(1.5, 6);
  });

  it('100 единиц с ордера ставку не меняют', () => {
    expect(run(0.05, 0.05, 1.5, 100, 1.5)).toBeCloseTo(1.5, 6);
  });

  it('у полного склада вычитается только то, что влезло', () => {
    const rate = netRatePerSecond({
      prev: D(0), before: D(990), after: D(1000), max: D(1000), oneOff: D(500), dt: 0.05,
    });
    expect(rate.toNumber()).toBe(0);
  });

  it('шаг 0,05 и 0,1 с дают одинаковую ставку', () => {
    expect(run(3, 0.05, 2)).toBeCloseTo(run(3, 0.1, 2), 9);
  });

  it('остановка возвращает ставку в точный ноль, а не в хвост экспоненты', () => {
    expect(run(60, 0.05, 0, 0, 5)).toBe(0);
  });

  it('без сглаживания — мгновенное значение', () => {
    expect(smoothRate(D(1), D(9), 0.05, 0).toNumber()).toBe(9);
  });
});

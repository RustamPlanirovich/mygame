import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { autoSellAmount } from './autoSell';

const run = (patch: Partial<Parameters<typeof autoSellAmount>[0]> = {}, rule = {}) =>
  autoSellAmount({
    rule: { enabled: true, threshold: 80, keepAmount: '0', ...rule },
    have: D(300),
    cap: D(300),
    unitPrice: D(15),
    maxUnits: D(0.6),
    ...patch,
  }).toNumber();

describe('автопродажа из настроек здания', () => {
  it('полный склад — продаёт, сколько пропускает линия', () => {
    expect(run()).toBe(0.6);
  });

  it('ниже порога, выключенная и без цены — не продаёт', () => {
    expect(run({ have: D(239) })).toBe(0);
    expect(run({}, { enabled: false })).toBe(0);
    expect(run({ unitPrice: D(0) })).toBe(0);
  });

  it('оставляет заказанный остаток', () => {
    expect(run({}, { keepAmount: '299.9' })).toBeCloseTo(0.1, 9);
    expect(run({}, { keepAmount: '500' })).toBe(0);
  });

  it('нижняя цена сравнивается с тем, что игрок получит', () => {
    expect(run({}, { minPrice: '15' })).toBe(0.6);
    expect(run({}, { minPrice: '15.1' })).toBe(0);
  });
});

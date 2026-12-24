import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { sharesForAmount } from './fundShares';

const shares = (amount: number, have = 40, value = 5000) => sharesForAmount(D(amount), D(have), D(value)).toNumber();

describe('сумма в ₡ → паи (bigplan 73)', () => {
  it('пропорционально стоимости', () => {
    expect(shares(2500)).toBe(20);
    expect(shares(50)).toBeCloseTo(0.4, 12);
  });
  it('«всё» и чуть меньше всего закрывают фонд целиком, без пылинки', () => {
    expect(shares(5000)).toBe(40);
    expect(shares(4999.99)).toBe(40);
    expect(shares(4990)).toBeLessThan(40);
  });
  it('больше, чем есть, не продаётся', () => {
    expect(shares(1e9)).toBe(40);
  });
  it('ноль, минус и пустой фонд — ноль паёв', () => {
    expect(shares(0)).toBe(0);
    expect(shares(-5)).toBe(0);
    expect(shares(10, 0, 0)).toBe(0);
  });
});

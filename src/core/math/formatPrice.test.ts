import { describe, expect, it } from 'vitest';
import { formatNumber, formatPrice } from './format';

describe('цена и нехватка (bigplan 77)', () => {
  it('целое до тысячи — без дроби, дробное и крупное — как всюду', () => {
    expect([80, 3, 999, 0].map(formatPrice)).toEqual(['80', '3', '999', '0']);
    expect(formatPrice(80.4)).toBe(formatNumber(80.4));
    expect(formatPrice(3000)).toBe(formatNumber(3000));
    // Хвост от умножений — всё ещё целая цена.
    expect(formatPrice(80.0000001)).toBe('80');
  });
});

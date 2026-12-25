import { describe, expect, it } from 'vitest';
import { formatNumber, formatPrice } from './format';

describe('цена и нехватка (bigplan 77)', () => {
  it('до тысячи — целым вверх, крупное — как всюду', () => {
    expect([80, 3, 999, 0].map(formatPrice)).toEqual(['80', '3', '999', '0']);
    // Вверх: ровно столько просит и нехватка, и покупка.
    expect([80.4, 620.1, 0.3].map(formatPrice)).toEqual(['81', '621', '1']);
    expect([999.7, 1000, 3000].map(formatPrice)).toEqual([1000, 1000, 3000].map(formatNumber));
    // Хвост от умножений — всё ещё целая цена.
    expect(formatPrice(80.0000001)).toBe('80');
  });
});

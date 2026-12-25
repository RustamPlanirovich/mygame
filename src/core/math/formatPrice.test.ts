import { describe, expect, it } from 'vitest';
import { formatHave, formatNumber, formatPrice } from './format';

describe('цена и нехватка (bigplan 77)', () => {
  it('до тысячи — целым вверх, крупное — как всюду', () => {
    expect([80, 3, 999, 0].map(formatPrice)).toEqual(['80', '3', '999', '0']);
    // Вверх: ровно столько просит и нехватка, и покупка.
    expect([80.4, 620.1, 0.3].map(formatPrice)).toEqual(['81', '621', '1']);
    expect([999.7, 1000, 3000].map(formatPrice)).toEqual([1000, 1000, 3000].map(formatNumber));
    // Хвост от умножений — всё ещё целая цена.
    expect(formatPrice(80.0000001)).toBe('80');
  });

  it('запас рядом с ценой — без пустых сотых, но и не больше, чем есть', () => {
    expect([0, 80, 12, 620.9].map(formatHave)).toEqual(['0', '80', '12', '620']);
    expect(formatHave(12.5)).toBe(formatNumber(12.5));
    expect(formatHave(4100)).toBe(formatNumber(4100));
    // Цена 80 при запасе 79.996: «80 из 80» с отказом рядом читалось бы ошибкой.
    expect(formatHave(79.996)).toBe(formatNumber(79.996));
  });
});

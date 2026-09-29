/**
 * Корзины истории цены (Scens/19, этап 6): последняя цена в корзине, объём только реальных
 * сделок, синтетика не прячет реальную сделку, пустые корзины не выдумываются.
 */
import { describe, expect, it } from 'vitest';
import { bucketPriceHistory, bucketSizeMs } from './market-price-history.js';

const M = 60_000;

describe('bucketPriceHistory', () => {
  it('цена — последняя в корзине, объём — сумма реальных', () => {
    const out = bucketPriceHistory(
      [
        { t: 10 * M + 1, price: 10, volume: 5, synthetic: false },
        { t: 10 * M + 30_000, price: 12, volume: 3, synthetic: false },
        { t: 25 * M, price: 9, volume: 1, synthetic: false },
      ],
      { bucketMs: 15 * M },
    );
    expect(out).toEqual([
      { t: 0, price: 12, volume: 8, synthetic: false },
      { t: 15 * M, price: 9, volume: 1, synthetic: false },
    ]);
  });

  it('синтетическая котировка не считается объёмом и не делает корзину синтетической при реальной сделке', () => {
    const out = bucketPriceHistory(
      [
        { t: 1, price: 10, volume: 100, synthetic: true },
        { t: 2, price: 11, volume: 2, synthetic: false },
        { t: 3, price: 10.5, volume: 100, synthetic: true },
      ],
      { bucketMs: M },
    );
    expect(out).toEqual([{ t: 0, price: 10.5, volume: 2, synthetic: false }]);
  });

  it('корзина из одной синтетики помечена, дырки не заполняются, мусор пропускается', () => {
    const out = bucketPriceHistory(
      [
        { t: 0, price: 10, volume: 0, synthetic: true },
        { t: 5 * M, price: 'нет', volume: 1, synthetic: false },
        { t: 9 * M, price: 0, volume: 1, synthetic: false },
      ],
      { bucketMs: 2 * M },
    );
    expect(out).toEqual([{ t: 0, price: 10, volume: 0, synthetic: true }]);
  });

  it('размер корзины: окно на число точек, не мельче минуты, окно и точки зажаты', () => {
    expect(bucketSizeMs(24, 96)).toBe(15 * M);
    expect(bucketSizeMs(1, 288)).toBe(M);
    expect(bucketSizeMs(1000, 10)).toBe(Math.floor((168 * 3_600_000) / 24));
    expect(() => bucketPriceHistory([], { bucketMs: 0 })).toThrow();
  });
});

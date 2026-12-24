import { describe, expect, it } from 'vitest';
import { resourceLabel } from '../i18n/label';
import { D } from '../math/format';
import { traderDealRefusal, traderSaleRefusal } from './traderDeal';

const deal = { wants: 'steel', wantsAmount: 200, gives: 'copper', givesAmount: 80 } as const;

describe('Торговец говорит, чего не хватает (bigplan 73)', () => {
  it('хватает стали и места — меняется', () => {
    expect(traderDealRefusal(deal, { stock: D(200), room: D(80) })).toBeNull();
  });

  it('не хватает товара — назван он и сколько ещё, вверх до целого', () => {
    expect(traderDealRefusal(deal, { stock: D('159.5'), room: D(0) })).toBe(`Не хватает: ${resourceLabel('steel')}, 41.`);
  });

  it('некуда положить — назван склад того, что он отдаёт, и сколько места недостаёт', () => {
    const text = traderDealRefusal(deal, { stock: D(900), room: D(30) });
    expect(text).toContain(resourceLabel('copper'));
    expect(text).toContain('на 50');
    // Запас выше вместимости (склад снесли): отрицательное место — это ноль, а не «ещё 90».
    expect(traderDealRefusal(deal, { stock: D(900), room: D(-10) })).toContain('на 80');
  });

  it('за кредиты: выкупленный спрос и пустой склад — разные причины', () => {
    expect(traderSaleRefusal(5, 5)).toBeNull();
    expect(traderSaleRefusal(0, 0)).toContain('до новых предложений');
    expect(traderSaleRefusal(0, 100)).toContain('складе');
  });
});

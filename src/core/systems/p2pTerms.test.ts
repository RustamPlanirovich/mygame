/** Цена займа у игрока — одними словами с банком и до нажатия (bigplan 77). */
import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { p2pBorrowMessage, p2pOverpay } from './p2pTerms';

const offer = { amount: '200000', interestRate: 0.12, termDays: 3, requiresCollateral: false };

describe('цена займа у игрока', () => {
  it('переплата — проценты вместе с комиссией выдачи: ровно то, что останется отдать сверх полученного', () => {
    const { sum, percent } = p2pOverpay(offer);
    // 200 000 × 12 % × 3 / 365 = 197.26 процентов и 2 000 комиссии.
    expect(sum.toNumber()).toBeCloseTo(2197.26, 2);
    expect(percent).toBeCloseTo(1.0986, 3);
  });

  it('потеря дохода вклада названа до займа — в час и за весь срок', () => {
    const text = p2pBorrowMessage(offer, 0, D(1200));
    expect(text).toContain('меньше на 1.20K ₡ в час');
    expect(text).toContain('до 86.40K ₡');
    expect(p2pBorrowMessage(offer, 0)).not.toContain('в час');
  });
});

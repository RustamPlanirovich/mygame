import { describe, expect, it } from 'vitest';
import { LOAN_PRODUCTS } from '../../../core/constants/funds';
import { bankLoanName } from './loanTexts';

describe('имя банковского кредита', () => {
  it('у каждого предложения своё: срок в кредите — единственное, что его выдаёт', () => {
    expect(LOAN_PRODUCTS.map((product) => bankLoanName(product.termDays))).toEqual(LOAN_PRODUCTS.map((product) => product.name));
  });

  it('срок, которого больше не предлагают, — без номера и без пустоты', () => {
    expect(bankLoanName(3)).toBe('Кредит банка');
  });
});

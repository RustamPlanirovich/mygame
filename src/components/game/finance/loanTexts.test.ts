import { describe, expect, it } from 'vitest';
import { LOAN_PRODUCTS } from '../../../core/constants/funds';
import { D } from '../../../core/math/format';
import { bankLoanName, dueText, vaultShortText } from './loanTexts';

describe('имя банковского кредита', () => {
  it('у каждого предложения своё: срок в кредите — единственное, что его выдаёт', () => {
    expect(LOAN_PRODUCTS.map((product) => bankLoanName(product.termDays))).toEqual(LOAN_PRODUCTS.map((product) => product.name));
  });

  it('срок, которого больше не предлагают, — без номера и без пустоты', () => {
    expect(bankLoanName(3)).toBe('Кредит банка');
  });
});

describe('срок займа (bigplan 77)', () => {
  const DAY = 86_400_000;
  it('первые сутки просрочки — уже просрочка, а не «ещё 0 дней»', () => {
    expect(dueText(1000, 1000 + DAY / 2)).toEqual({ late: true, text: 'просрочен' });
    expect(dueText(1000, 1000 + 2.5 * DAY)).toEqual({ late: true, text: 'просрочен на 2 дня' });
  });
  it('до срока — дни, а в последние сутки так и сказано', () => {
    expect(dueText(DAY * 2.2, 0)).toEqual({ late: false, text: 'ещё 3 дня' });
    expect(dueText(DAY / 3, 0)).toEqual({ late: false, text: 'осталось меньше суток' });
  });
});

describe('нехватка в сейфе (bigplan 77)', () => {
  it('названа разницей: округлённые «нужно» и «есть» выглядят одинаково', () => {
    expect(vaultShortText(D('200821.917809'), D('200820'))).toBe('Не хватает 1.92 ₡ в сейфе биржи.');
  });
});

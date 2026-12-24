/** Предел банка: строка сверху, карточки и форма говорят одно и то же (bigplan 73). */
import { describe, expect, it } from 'vitest';
import { LOAN_PRODUCTS } from '../core/constants/funds';
import { LOAN_COLLATERAL_PERCENT } from '../core/constants/financeParams';
import { D, formatNumber } from '../core/math/format';
import { bankOfferText, loanAmountProblem, loanOffer, type LoanConditions } from './loanOffers';

const conditions = (part: Partial<LoanConditions> = {}): LoanConditions => ({
  creditScore: 600, capacity: D(60_000), debt: D(0), freeSavings: D(0), refusal: null, ...part,
});
const offers = (c: LoanConditions) => LOAN_PRODUCTS.map((p) => loanOffer(p, c));
const blocked = (c: LoanConditions) => Object.fromEntries(offers(c).map((o) => [o.product.id, o.blocked]));

describe('после займа 25 000 из 30 000', () => {
  const c = conditions({ capacity: D(35_000), debt: D(25_470) });

  it('взять нельзя ничего — и сверху не сказано «даст до»', () => {
    expect(blocked(c).quick_loan).toBe('Предел занят долгом');
    expect(blocked(c).standard_loan).toBe(`Осталось ${formatNumber(D(4530))} ₡, а этот кредит — от ${formatNumber(D(5000))} ₡`);
    expect(bankOfferText(offers(c), c)).toBe(`Пока банк не даст: вы уже должны ${formatNumber(D(25_470))} ₡, а предел общий на все кредиты вместе. Погасите часть долга.`);
  });
});

describe('обещанное сверху можно взять', () => {
  it('при любом долге и вкладе сумма строки — предел доступной карточки', () => {
    for (const creditScore of [300, 600, 850]) {
      for (const debt of [0, 500, 5500, 25_470, 200_000]) {
        for (const freeSavings of [0, 20_000, 10_000_000]) {
          const c = conditions({ creditScore, debt: D(debt), capacity: D(creditScore * 100 - debt).max(0), freeSavings: D(freeSavings) });
          const open = offers(c).filter((o) => !o.blocked);
          const text = bankOfferText(offers(c), c);
          expect(text.startsWith('Сейчас банк даст до')).toBe(open.length > 0);
          for (const o of open) {
            expect(o.max.gte(o.min)).toBe(true);
            expect(loanAmountProblem(o.max.toString(), o)).toBeNull();
          }
          if (open.length > 0) expect(open.some((o) => text.includes(`${formatNumber(o.max)} ₡ — «${o.product.name}»`))).toBe(true);
        }
      }
    }
  });

  it('кредит под залог не обещают тому, у кого на вкладе пусто', () => {
    const c = conditions({ creditScore: 700, capacity: D(1_000_000) });
    expect(blocked(c).business_loan).toContain('Нужен залог от');
    const rich = conditions({ ...c, freeSavings: D(40_000 * LOAN_COLLATERAL_PERCENT.get() / 100) });
    expect(offers(rich).find((o) => o.product.id === 'business_loan')).toMatchObject({ blocked: null });
    expect(offers(rich).find((o) => o.product.id === 'business_loan')!.max.toNumber()).toBeCloseTo(40_000, 6);
  });

  it('дефолт и три кредита закрывают всё', () => {
    const c = conditions({ refusal: 'У вас уже три кредита.' });
    expect(bankOfferText(offers(c), c)).toBe('Сейчас банк не даст ничего. У вас уже три кредита.');
  });
});

it('сумма вне пределов видна до нажатия', () => {
  const offer = loanOffer(LOAN_PRODUCTS.find((p) => p.id === 'standard_loan')!, conditions());
  const text = `Этот кредит — от ${formatNumber(D(5000))} ₡ до ${formatNumber(D(30_000))} ₡.`;
  expect(loanAmountProblem('40000', offer)).toBe(text);
  expect(loanAmountProblem('100', offer)).toBe(text);
  expect(loanAmountProblem('30000', offer)).toBeNull();
  expect(loanAmountProblem('', offer)).toBeNull();
});

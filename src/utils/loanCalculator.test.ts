/**
 * Кредиты работают по своим условиям: срок — это срок, платёж — это платёж.
 * Аудит 12.2026, п. 37, 41, 131, 132, 174.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Loan, LoanProduct } from '../core/gameTypes.finance';
import { FINANCE_CONFIG } from '../core/gameTypes.finance';
import { LOAN_PRODUCTS } from '../core/constants/funds';
import { D } from '../core/math/format';
import {
  calculateEarlyPayoff,
  calculateTotalPayment,
  checkMissedPayments,
  createLoan,
  duePayment,
  loanPlan,
  maxLoanForProduct,
  processLoanPayment,
  trimLoans,
} from './loanCalculator';

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2027, 0, 1);
const product = (id: string): LoanProduct => LOAN_PRODUCTS.find((p) => p.id === id)!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('кредит от выдачи до закрытия плановыми платежами', () => {
  it.each(LOAN_PRODUCTS.map((p) => [p.name, p] as const))('%s', (_name, p) => {
    const amount = D(p.minAmount);
    let loan = createLoan(p, amount, p.baseInterestRate);
    const total = D(loan.remainingBalance);
    let paid = D(0);
    let payments = 0;

    while (loan.status === 'active' && payments < 50) {
      // Платим в последний момент перед сроком: просрочки быть не должно.
      vi.setSystemTime(loan.nextPaymentDate);
      expect(checkMissedPayments(loan).isMissed).toBe(false);
      const result = processLoanPayment(loan, D(loan.monthlyPayment));
      paid = paid.add(result.paid);
      loan = result.updatedLoan;
      payments++;
    }

    expect(loan.status).toBe('paid');
    expect(loan.missedPayments).toBe(0);
    expect(payments).toBe(Math.ceil(p.termDays / 30));
    // Последний платёж — не позже обещанного срока.
    expect(Date.now()).toBe(START + p.termDays * DAY);
    expect(paid.div(total).toNumber()).toBeCloseTo(1, 9);
    expect(total.gt(amount)).toBe(true);
  });
});

describe('срок кредита (п. 132)', () => {
  it('недельный кредит нужно вернуть через неделю, а не через месяц', () => {
    const loan = createLoan(product('quick_loan'), D(1000), 0.15);
    expect(loan.nextPaymentDate).toBe(START + 7 * DAY);
  });

  it('копеечные платежи не двигают срок', () => {
    let loan = createLoan(product('standard_loan'), D(5000), 0.1);
    const due = loan.nextPaymentDate;
    for (let i = 0; i < 130; i++) {
      const result = processLoanPayment(loan, D(0.01));
      expect(result.onTime).toBe(false);
      loan = result.updatedLoan;
    }
    expect(loan.nextPaymentDate).toBe(due);
  });

  it('взнос, собранный частями, засчитывается один раз — когда набрался', () => {
    let loan = createLoan(product('business_loan'), D(25000), 0.08);
    const first = loan.nextPaymentDate;
    const half = D(loan.monthlyPayment).div(2);

    const one = processLoanPayment(loan, half);
    expect(one.onTime).toBe(false);
    expect(one.updatedLoan.nextPaymentDate).toBe(first);
    loan = one.updatedLoan;

    const two = processLoanPayment(loan, half.mul(1.0001));
    expect(two.onTime).toBe(true);
    expect(two.updatedLoan.nextPaymentDate).toBe(first + 30 * DAY);
  });

  it('взнос впрок гасит долг, но второй раз за период рейтинг не поднимает', () => {
    const loan = createLoan(product('mega_loan'), D(100000), 0.06);
    const one = processLoanPayment(loan, D(loan.monthlyPayment));
    const two = processLoanPayment(one.updatedLoan, D(loan.monthlyPayment));
    expect(one.onTime).toBe(true);
    expect(two.onTime).toBe(false);
  });

  it('лимит — меньшее из карточки продукта и общего', () => {
    const quick = product('quick_loan');
    expect(maxLoanForProduct(quick, 600, D(20_000_000)).toNumber()).toBe(6000);
    expect(maxLoanForProduct(quick, 600, D(2500)).toNumber()).toBe(2500);
  });

  it('непогашенный долг занимает лимит карточки (bigplan 71)', () => {
    const quick = product('quick_loan');
    const capacity = D(20_000_000);
    expect(maxLoanForProduct(quick, 600, capacity, D(2000)).toNumber()).toBe(4000);
    expect(maxLoanForProduct(quick, 600, capacity, D(300_000)).toNumber()).toBe(0);
  });
});

describe('платёж, который спишет банк (bigplan 77)', () => {
  it('остаток взноса закрывает срок, какую бы часть ни внесли раньше', () => {
    // «Взнос минус часть» плюс часть не всегда ровно взнос: без допуска кредит считался бы просроченным.
    const loan = { ...createLoan(product('business_loan'), D(100_000), 0.137), monthlyPayment: '381.77048999999994' };
    for (const periodPaid of ['0', '5.712276658354114', '13.328645536159598', '20.945014413965083', '380']) {
      const part = { ...loan, periodPaid };
      const due = duePayment(part, part.nextPaymentDate)!;
      const after = processLoanPayment(part, due).updatedLoan;
      expect([periodPaid, after.nextPaymentDate]).toEqual([periodPaid, loan.nextPaymentDate + 30 * DAY]);
      expect(D(after.periodPaid!).toNumber()).toBeCloseTo(0, 6);
    }
  });

  it('план до «Взять» совпадает с тем, что окажется у взятого кредита', () => {
    for (const id of ['quick_loan', 'business_loan']) {
      const plan = loanPlan(product(id), D(50_000), 0.15);
      let loan = createLoan(product(id), D(50_000), 0.15);
      expect(plan.firstDate).toBe(loan.nextPaymentDate);
      expect(plan.total.toString()).toBe(loan.remainingBalance);
      let paid = 0;
      for (; loan.status === 'active' && paid < 20; paid++) loan = processLoanPayment(loan, duePayment(loan, loan.nextPaymentDate)!).updatedLoan;
      expect([id, paid]).toEqual([id, plan.payments]);
    }
  });

  it('до срока списывать нечего, а с закрытого кредита — никогда', () => {
    const loan = createLoan(product('quick_loan'), D(1000), 0.15);
    expect(duePayment(loan, loan.nextPaymentDate - 1)).toBeNull();
    expect(duePayment(loan, loan.nextPaymentDate)!.toString()).toBe(loan.remainingBalance);
    expect(duePayment({ ...loan, status: 'paid' }, loan.nextPaymentDate + DAY)).toBeNull();
    expect(duePayment({ ...loan, status: 'defaulted' }, loan.nextPaymentDate + DAY)).toBeNull();
  });
});

describe('переплата и досрочное погашение (п. 37, 131)', () => {
  it('больше остатка банк не берёт', () => {
    const loan = createLoan(product('quick_loan'), D(1000), 0.15);
    const { paid, isFullyPaid } = processLoanPayment(loan, D(100_000));
    expect(paid.eq(D(loan.remainingBalance))).toBe(true);
    expect(isFullyPaid).toBe(true);
  });

  it('сумма со скидкой закрывает кредит', () => {
    const loan = createLoan(product('mega_loan'), D(100000), 0.06);
    const { earlyPayoffAmount, savings } = calculateEarlyPayoff(loan);
    expect(savings.gt(0)).toBe(true);
    // Скидка — только с процентов: вернуть меньше взятого нельзя.
    expect(earlyPayoffAmount.gte(100000)).toBe(true);

    const { updatedLoan } = processLoanPayment(loan, earlyPayoffAmount, { closeLoan: true });
    expect(updatedLoan.status).toBe('paid');
    expect(updatedLoan.remainingBalance).toBe('0');
  });

  it('после срока досрочное погашение не дороже остатка', () => {
    const loan = createLoan(product('standard_loan'), D(5000), 0.1);
    const { earlyPayoffAmount, savings } = calculateEarlyPayoff(loan, loan.dueDate + 200 * DAY);
    expect(savings.toNumber()).toBe(0);
    expect(earlyPayoffAmount.eq(D(loan.remainingBalance))).toBe(true);
  });
});

describe('просрочка (п. 37)', () => {
  const overdue = () => {
    const loan = createLoan(product('quick_loan'), D(1000), 0.15);
    vi.setSystemTime(loan.nextPaymentDate + 1);
    return loan;
  };

  it('проверка раз в 5 секунд: один пропущенный срок — одна просрочка', () => {
    let loan: Loan = overdue();
    let missed = 0;
    for (let i = 0; i < 100; i++) {
      const check = checkMissedPayments(loan);
      if (check.isMissed) missed++;
      loan = check.updatedLoan;
      vi.advanceTimersByTime(5000);
    }
    expect(missed).toBe(1);
    expect(loan.status).toBe('active');
    expect(loan.missedPayments).toBe(1);
  });

  it('третья просрочка — дефолт', () => {
    let loan: Loan = overdue();
    const statuses: string[] = [];
    for (let i = 0; i < 3; i++) {
      loan = checkMissedPayments(loan).updatedLoan;
      statuses.push(loan.status);
      vi.setSystemTime(loan.nextPaymentDate + 1);
    }
    expect(statuses).toEqual(['active', 'active', 'defaulted']);
    expect(loan.defaultedAt).toBeGreaterThan(0);
  });

  it('год отсутствия — одна просрочка и время расплатиться, а не дефолт на входе', () => {
    const loan = createLoan(product('mega_loan'), D(100000), 0.06);
    vi.setSystemTime(START + 365 * DAY);
    const first = checkMissedPayments(loan);
    expect(first.updatedLoan.missedPayments).toBe(1);
    expect(first.updatedLoan.nextPaymentDate).toBeGreaterThan(Date.now() + DAY);
    expect(checkMissedPayments(first.updatedLoan).isMissed).toBe(false);
  });

  it('кредит из старого сейва, без новых полей, платится как обычно', () => {
    const { periodPaid: _p, defaultedAt: _d, ...old } = createLoan(product('standard_loan'), D(5000), 0.1);
    const { updatedLoan } = processLoanPayment(old as Loan, D(old.monthlyPayment));
    expect(updatedLoan.status).toBe('paid');
  });
});

describe('список кредитов (п. 174)', () => {
  it('обрезаются только закрытые: действующие и долги после дефолта остаются все', () => {
    const base = createLoan(product('quick_loan'), D(1000), 0.15);
    const owed: Loan = { ...base, id: 'owed', status: 'defaulted', defaultedAt: START };
    const paid = Array.from({ length: 60 }, (_, i): Loan => ({ ...base, id: `p${i}`, status: 'paid', remainingBalance: '0' }));
    const kept = trimLoans([owed, { ...base, id: 'live' }, ...paid]);
    expect(kept.map((l) => l.id).slice(0, 2)).toEqual(['owed', 'live']);
    expect(kept).toHaveLength(2 + FINANCE_CONFIG.MAX_CLOSED_LOANS);
    expect(kept[kept.length - 1].id).toBe('p59');
  });

  it('полная сумма к выплате — это плановый платёж на их число', () => {
    const loan = createLoan(product('business_loan'), D(25000), 0.08);
    expect(calculateTotalPayment(D(25000), 0.08, 90).eq(D(loan.remainingBalance))).toBe(true);
  });
});

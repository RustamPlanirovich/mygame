/** Метка у «Финансов» зовёт, только когда игроку есть что делать (bigplan 77). */
import { describe, expect, it } from 'vitest';
import { LOAN_PRODUCTS } from '../constants/funds';
import type { Loan } from '../gameTypes.finance';
import { D } from '../math/format';
import { createLoan } from '../../utils/loanCalculator';
import { loansWaiting } from './loansDue';

const HOUR = 3_600_000;
const bankLoan = (over: Partial<Loan> = {}) => ({ ...createLoan(LOAN_PRODUCTS[0], D(1000), 0.15), ...over });
const playerLoan = (dueDate: number, over = {}) => ({ status: 'active' as const, remainingBalance: '500', dueDate, ...over });
const NOW = 1_800_000_000_000;

describe('займы, которые ждут игрока', () => {
  it('кредит банка — когда в срок списывать будет нечего', () => {
    const soon = bankLoan({ nextPaymentDate: NOW + 5 * HOUR });
    expect(loansWaiting([soon], [], D(100), NOW)).toBe(1);
    expect(loansWaiting([soon], [], D(1e6), NOW)).toBe(0);
    expect(loansWaiting([bankLoan({ nextPaymentDate: NOW + 50 * HOUR })], [], D(0), NOW)).toBe(0);
    expect(loansWaiting([{ ...soon, status: 'paid', remainingBalance: '0' }], [], D(0), NOW)).toBe(0);
    expect(loansWaiting([{ ...soon, status: 'defaulted', defaultedAt: NOW - HOUR, nextPaymentDate: NOW + 500 * HOUR }], [], D(1e6), NOW)).toBe(1);
  });

  it('заём у игрока — за сутки до срока и пока просрочен', () => {
    const count = (loan: ReturnType<typeof playerLoan>) => loansWaiting([], [loan], D(1e9), NOW);
    expect(count(playerLoan(NOW + 23 * HOUR))).toBe(1);
    expect(count(playerLoan(NOW + 25 * HOUR))).toBe(0);
    expect(count(playerLoan(NOW - 90 * HOUR, { status: 'defaulted' }))).toBe(1);
    expect(count(playerLoan(NOW - 90 * HOUR, { status: 'paid' }))).toBe(0);
    expect(count(playerLoan(NOW - 90 * HOUR, { remainingBalance: '0' }))).toBe(0);
  });
});

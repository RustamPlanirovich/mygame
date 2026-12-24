/**
 * Чистые проверки взноса в сейф: без базы. Проводка целиком — saves-integration.test.js.
 */
import { describe, expect, it } from 'vitest';
import { readVaultOp, refuseBorrowedDeposit } from './vault-ops.js';

const op = (kind, amount, resource = '__credits__') =>
  readVaultOp({ id: 'ffffffff-ffff-4fff-bfff-ffffffffffff', kind, resource, amount });
const loan = (over = {}) => ({ status: 'active', remainingBalance: '20100', ...over });
const save = (credits, loans) => ({ currency: { credits: String(credits) }, finance: { loans } });

describe('заёмное в сейф биржи не вносят (bigplan 71)', () => {
  it('отказывает, если после взноса не хватит вернуть долг банку', () => {
    expect(() => refuseBorrowedDeposit(save(21_000, [loan()]), op('deposit', '21000'))).toThrow('BORROWED_DEPOSIT');
    expect(() => refuseBorrowedDeposit(save(21_000, [loan()]), op('deposit', '900'))).not.toThrow();
    expect(() => refuseBorrowedDeposit(save(21_000, [loan()]), op('deposit', '900.000001'))).toThrow('BORROWED_DEPOSIT');
  });

  it('долги складываются, остаток после дефолта тоже долг, а закрытые и старые дефолты — нет', () => {
    const owed = [loan({ remainingBalance: '500' }), loan({ status: 'defaulted', defaultedAt: 1, remainingBalance: '400' })];
    expect(() => refuseBorrowedDeposit(save(1000, owed), op('deposit', '101'))).toThrow('BORROWED_DEPOSIT');
    expect(() => refuseBorrowedDeposit(save(1000, owed), op('deposit', '100'))).not.toThrow();
    const settled = [loan({ status: 'paid' }), loan({ status: 'defaulted' })];
    expect(() => refuseBorrowedDeposit(save(1000, settled), op('deposit', '1000'))).not.toThrow();
  });

  it('товары не вносятся, пока долг больше кредитов на руках: их могли купить на заёмное (bigplan 73)', () => {
    expect(() => refuseBorrowedDeposit(save(20_099, [loan()]), op('deposit', '5', 'steel'))).toThrow('BORROWED_DEPOSIT');
    expect(() => refuseBorrowedDeposit(save(20_100, [loan()]), op('deposit', '900000', 'steel'))).not.toThrow();
    expect(() => refuseBorrowedDeposit(save(0, [loan({ status: 'paid' })]), op('deposit', '5', 'steel'))).not.toThrow();
  });

  it('вывод и сейв без банка не трогает', () => {
    expect(() => refuseBorrowedDeposit(save(0, [loan()]), op('withdraw', '5'))).not.toThrow();
    expect(() => refuseBorrowedDeposit(save(0, [loan()]), op('withdraw', '5', 'steel'))).not.toThrow();
    for (const finance of [undefined, null, {}, { loans: 'x' }, { loans: [null, {}] }]) {
      expect(() => refuseBorrowedDeposit({ currency: { credits: '10' }, finance }, op('deposit', '10'))).not.toThrow();
    }
  });
});

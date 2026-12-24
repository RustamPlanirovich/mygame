/**
 * Окно «Взять заём» обещает ровно то, что посчитает сервер (bigplan 71). Без базы: сверяются две
 * чистые формулы, клиентская и серверная.
 */
import { describe, expect, it } from 'vitest';
import { p2pBorrowMessage, p2pBorrowTerms } from '../src/core/systems/p2pTerms';
import { D } from '../src/core/math/format';
import { feeUnits, fromUnits, toUnits } from './market-vault.js';
import { loanTerms } from './p2p-service.js';

const offers = [
  ['1000', 0.01, 1], ['10000', 0.1, 30], ['12345.678901', 0.185, 13], ['10000000', 0.5, 365], ['50000', 0.05, 73],
];

describe('условия займа у игрока', () => {
  it.each(offers)('%s ₡ под %s на %s дн. — как у сервера', (amount, interestRate, termDays) => {
    const server = loanTerms(amount, interestRate, termDays);
    const shown = p2pBorrowTerms({ amount, interestRate, termDays, requiresCollateral: true }, 0);
    const near = (value, units) => expect(value.sub(D(fromUnits(units))).abs().toNumber()).toBeLessThan(0.00001);
    near(shown.interest, server.interest);
    near(shown.total, server.total);
    near(shown.collateral, server.total);
    near(shown.received, server.principal - feeUnits(server.principal, toUnits('1')));
  });

  it('текст называет приход, возврат, день и залог — и не пугает залогом там, где его нет', () => {
    const offer = { amount: '10000', interestRate: 0.1, termDays: 30, requiresCollateral: true };
    const now = Date.UTC(2027, 0, 1, 12);
    const text = p2pBorrowMessage(offer, now);
    expect(text).toContain('придёт 9.90K ₡');
    expect(text).toContain('Вернуть нужно 10.08K ₡ до 31.01.2027');
    expect(text).toContain('досрочный возврат их не уменьшит');
    expect(text).toContain('В залог заморозится 10.08K ₡');
    expect(p2pBorrowMessage({ ...offer, requiresCollateral: false }, now)).not.toContain('залог');
  });
});

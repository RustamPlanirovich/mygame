import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { purchasePower, shortageText, topUpPlan, topUpText } from './bankTopUp';

const plan = (cost: number, account: number, cash: number) => {
  const { fromAccount, fromCash, shortage } = topUpPlan(D(cost), D(account), D(cash));
  return [fromAccount.toNumber(), fromCash.toNumber(), shortage.toNumber()];
};

describe('покупка с добором из кассы (bigplan 73)', () => {
  it('сначала счёт, потом касса, и только потом — нехватка', () => {
    expect(plan(100, 500, 500)).toEqual([100, 0, 0]);
    expect(plan(1540, 750, 5000)).toEqual([750, 790, 0]);
    expect(plan(700, 0, 700)).toEqual([0, 700, 0]);
    expect(plan(1000, 300, 200)).toEqual([300, 200, 500]);
  });

  it('списывается ровно цена: счёт + касса + нехватка', () => {
    for (const [cost, account, cash] of [[1, 0, 0], [999.99, 100.5, 5000], [1e30, 1e29, 1e31], [0, 5, 5]]) {
      const p = topUpPlan(D(cost), D(account), D(cash));
      const sum = p.fromAccount.add(p.fromCash).add(p.shortage);
      expect(sum.sub(cost).abs().lte(D(cost).mul(1e-12))).toBe(true);
      expect(p.fromAccount.lte(account) && p.fromCash.lte(cash)).toBe(true);
    }
  });

  it('отрицательный остаток не даёт потратить больше, чем есть', () => {
    expect(plan(100, -50, 100)).toEqual([0, 100, 0]);
    expect(purchasePower(D(-50), D(100)).toNumber()).toBe(100);
  });

  it('строка под формой называет каждое место, откуда уйдут деньги', () => {
    expect(topUpText(topUpPlan(D(1540), D(750), D(5000)))).toBe('Со счёта в банке 750 ₡, из кассы базы доберём 790 ₡.');
    expect(topUpText(topUpPlan(D(100), D(500), D(0)))).toContain('со счёта');
    expect(topUpText(topUpPlan(D(100), D(0), D(500)))).toContain('из кассы базы');
    expect(topUpText(topUpPlan(D(0), D(10), D(10)))).toBeNull();
  });

  it('отказ складывает оба места, а без кассы говорит только о счёте', () => {
    expect(shortageText(D(1000), D(300), D(200))).toContain('500');
    expect(shortageText(D(1000), D(300), null)).toContain('на счёте в банке 300');
  });
});

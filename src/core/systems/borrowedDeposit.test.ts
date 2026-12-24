import { describe, expect, it } from 'vitest';
import { D } from '../math/format';
import { borrowedDepositRefusal, borrowedGoodsRefusal, ownCredits } from './borrowedDeposit';

describe('взнос заёмного в сейф биржи (bigplan 71)', () => {
  it('своё — кредиты минус долг банку, и не меньше нуля', () => {
    expect(ownCredits(D(21_000), D(20_100)).toNumber()).toBe(900);
    expect(ownCredits(D(5000), D(20_100)).toNumber()).toBe(0);
    expect(ownCredits(D(5000), D(0)).toNumber()).toBe(5000);
  });

  it('без долга не вмешивается вовсе — даже если столько нет: об этом скажет другая проверка', () => {
    expect(borrowedDepositRefusal(D(100), D(0), D(5000))).toBeNull();
  });

  it('небольшой долг не мешает вносить своё', () => {
    expect(borrowedDepositRefusal(D(1_000_000), D(5100), D(900_000))).toBeNull();
    expect(borrowedDepositRefusal(D(1_000_000), D(5100), D(994_900))).toBeNull();
  });

  it('отказ называет, сколько внести можно и сколько должен', () => {
    const text = borrowedDepositRefusal(D(21_000), D(20_100), D(21_000))!;
    expect(text).toContain('900');
    expect(text).toContain('20.10K');
    expect(borrowedDepositRefusal(D(5000), D(20_100), D(1))).toContain('пока нельзя');
  });

  it('товары не вносятся, пока долг больше кредитов на руках: их могли купить на заёмное (bigplan 73)', () => {
    const text = borrowedGoodsRefusal(D(900), D(20_100))!;
    expect(text).toContain('20.10K');
    expect(text).toContain('900');
    expect(borrowedGoodsRefusal(D(20_099), D(20_100))).not.toBeNull();
    expect(borrowedGoodsRefusal(D(20_100), D(20_100))).toBeNull();
    expect(borrowedGoodsRefusal(D(0), D(0))).toBeNull();
  });
});

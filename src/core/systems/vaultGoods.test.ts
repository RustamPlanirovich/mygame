import { describe, expect, it } from 'vitest';
import { SANDBOX_DEPOSIT_REFUSED } from '../constants/maps';
import { FILE_RUN_DEPOSIT_REFUSED } from '../i18n/saveTexts';
import { D } from '../math/format';
import { goodsDepositRefusal, goodsWithdrawCheck, vaultShortfall } from './vaultGoods';

const put = (patch: Partial<Parameters<typeof goodsDepositRefusal>[0]>) =>
  goodsDepositRefusal({ amount: D(10), held: D(50), borrowed: null, sandbox: false, ...patch });
const take = (amount: number, available: number, room: number) =>
  goodsWithdrawCheck({ amount: D(amount), available: D(available), room: D(room) });

describe('товар в сейф биржи и обратно (bigplan 73)', () => {
  it('вносить нельзя из песочницы и под долгом банку — даже своё со склада', () => {
    expect(put({})).toBeNull();
    expect(put({ sandbox: true })).toBe(SANDBOX_DEPOSIT_REFUSED);
    expect(put({ fromFile: true })).toBe(FILE_RUN_DEPOSIT_REFUSED);
    expect(put({ fromFile: false })).toBeNull();
    expect(put({ borrowed: 'Вы должны банку 500 ₡.' })).toBe('Вы должны банку 500 ₡.');
    expect(put({ held: D(0) })).toMatch(/нет/);
    expect(put({ amount: D(0) })).toMatch(/Укажите/);
    expect(put({ amount: D(51) })).toMatch(/только 50/);
  });

  it('вывод: полный склад — отказ, мало места — предупреждение', () => {
    expect(take(10, 50, 100)).toEqual({ refusal: null, note: null });
    expect(take(10, 0, 100).refusal).toMatch(/нет/);
    expect(take(10, 50, 0).refusal).toMatch(/Склад полон/);
    expect(take(60, 50, 100).refusal).toMatch(/свободно 50/);
    expect(take(10, 50, 4)).toEqual({ refusal: null, note: expect.stringMatching(/влезет 4/) });
  });

  it('недостающее округляется вверх: внесённого хватает на сделку', () => {
    const missing = vaultShortfall(D('100.00000019'), D(40));
    expect(missing.toNumber()).toBe(60.000001);
    expect(D(40).add(missing).gte('100.00000019')).toBe(true);
    expect(vaultShortfall(D(10), D(10)).toNumber()).toBe(0);
  });
});
